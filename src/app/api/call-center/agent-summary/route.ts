import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";
import { EGYPT_CALLS_TABLE, BIRDIE_CALLS_TABLE, type CallCenterLogRow } from "@/lib/call-center-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { selectInChunks } from "@/lib/supabase-chunk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type WhatsAppMessageRow = {
  id: string;
  customer_phone: string;
  body: string | null;
  direction: string | null;
  created_at: string;
  status?: string | null;
};

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) return null;

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getDateRange(dateValue: string) {
  const start = new Date(`${dateValue}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

function isAnsweredCall(log: CallCenterLogRow) {
  const disposition = String(log.disposition || "").toLowerCase();
  return (
    Number(log.duration_seconds || 0) >= 3 ||
    String(log.status || "").toLowerCase() === "completed" ||
    disposition === "interested" ||
    disposition === "handled"
  );
}

function isMissedCall(log: CallCenterLogRow) {
  const disposition = String(log.disposition || "").toLowerCase();
  return (
    disposition === "no answer" ||
    disposition === "busy" ||
    (String(log.status || "").toLowerCase() === "dialed" && !log.ended_at && !log.duration_seconds)
  );
}

function isInboundCall(log: CallCenterLogRow) {
  return (
    String(log.status || "").toLowerCase() === "inbound" ||
    String(log.routed_number || "").toUpperCase().startsWith("IN:")
  );
}

function getPhoneCandidates(logs: CallCenterLogRow[]) {
  const phones = new Set<string>();

  for (const log of logs) {
    const raw = String(log.phone_number || "").trim();
    const digits = raw.replace(/\D/g, "");
    const normalized = normalizeWhatsAppPhone(raw);

    if (raw) phones.add(raw);
    if (digits) phones.add(digits);
    if (normalized) phones.add(normalized);
  }

  return [...phones].slice(0, 100);
}

function summarizeWhatsApp(messages: WhatsAppMessageRow[]) {
  const grouped = new Map<
    string,
    {
      phone: string;
      lastMessage: string;
      lastDirection: string;
      lastAt: string;
      messageCount: number;
      inboundCount: number;
      outboundCount: number;
    }
  >();

  for (const message of messages) {
    const phone = normalizeWhatsAppPhone(message.customer_phone) || message.customer_phone;
    if (!phone) continue;
    const existing = grouped.get(phone);
    const direction = String(message.direction || "");

    if (!existing) {
      grouped.set(phone, {
        phone,
        lastMessage: String(message.body || ""),
        lastDirection: direction,
        lastAt: message.created_at,
        messageCount: 1,
        inboundCount: direction === "inbound" ? 1 : 0,
        outboundCount: direction === "outbound" ? 1 : 0,
      });
      continue;
    }

    existing.messageCount += 1;
    if (direction === "inbound") existing.inboundCount += 1;
    if (direction === "outbound") existing.outboundCount += 1;

    if (new Date(message.created_at).getTime() > new Date(existing.lastAt).getTime()) {
      existing.lastMessage = String(message.body || "");
      existing.lastDirection = direction;
      existing.lastAt = message.created_at;
    }
  }

  return [...grouped.values()].sort(
    (a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime(),
  );
}

export async function GET(req: NextRequest) {
  try {
    const session = readSession(req);
    if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const url = new URL(req.url);
    // A manager may summarise any agent; a plain agent is pinned to their OWN
    // summary — never another colleague's by passing ?agent_username= (BOLA).
    const agentUsername = canManageCallCenter(session)
      ? url.searchParams.get("agent_username")?.trim().toLowerCase()
      : String(session.u).toLowerCase();
    const date = url.searchParams.get("date")?.trim() || new Date().toISOString().slice(0, 10);
    const region = url.searchParams.get("region") === "ksa" ? "ksa" : "egypt";
    const table = region === "ksa" ? BIRDIE_CALLS_TABLE : EGYPT_CALLS_TABLE;
    const brand = region === "ksa" ? "birdie" : "sanad";

    if (!agentUsername) {
      return NextResponse.json({ ok: false, error: "agent_username is required" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing" },
        { status: 500 },
      );
    }

    const range = getDateRange(date);

    const [{ count: totalCalls, error: totalError }, { data: logs, error: logsError }] =
      await Promise.all([
        supabase
          .from(table)
          .select("id", { count: "exact", head: true })
          .eq("agent_username", agentUsername),
        supabase
          .from(table)
          .select("*")
          .eq("agent_username", agentUsername)
          .order("started_at", { ascending: false })
          .limit(5000),
      ]);

    if (totalError || logsError) {
      return NextResponse.json(
        { ok: false, error: totalError?.message || logsError?.message || "Failed to load calls" },
        { status: 500 },
      );
    }

    const callLogs = (logs || []) as CallCenterLogRow[];
    // Calls that happened on the SELECTED report date. Every per-day metric below
    // (answered / missed / inbound / the calls list) is computed from THIS set so
    // picking a date actually filters the data to that day.
    const dayLogs = callLogs.filter((log) => {
      const time = new Date(log.started_at).getTime();
      return time >= new Date(range.start).getTime() && time < new Date(range.end).getTime();
    });

    let whatsAppMessages: WhatsAppMessageRow[] = [];

    const { data: dateWhatsAppRows, error: whatsAppError } = await supabase
      .from("whatsapp_messages")
      .select("id, customer_phone, body, direction, created_at, status")
      .eq("raw_payload->>brand", brand)
      .gte("created_at", range.start)
      .lt("created_at", range.end)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (!whatsAppError) {
      whatsAppMessages = (dateWhatsAppRows || []) as WhatsAppMessageRow[];
    }

    if (!whatsAppMessages.length) {
      const phoneCandidates = getPhoneCandidates(callLogs);
      if (phoneCandidates.length > 0) {
        // Batched: the candidates come from the agent's call log, which for a busy
        // month runs well past the number of values a single `.in()` survives — the
        // request is then refused and the summary silently shows no messages.
        const { data } = await selectInChunks<WhatsAppMessageRow>(phoneCandidates, (chunk) =>
          supabase
            .from("whatsapp_messages")
            .select("id, customer_phone, body, direction, created_at, status")
            .eq("raw_payload->>brand", brand)
            .in("customer_phone", chunk)
            .order("created_at", { ascending: false })
            .limit(1000),
        );

        whatsAppMessages = data as WhatsAppMessageRow[];
      }
    }

    const whatsAppConversations = summarizeWhatsApp(whatsAppMessages);

    return NextResponse.json({
      ok: true,
      agentUsername,
      region,
      date,
      stats: {
        // Lifetime reference (labelled "All saved calls" in the UI).
        totalCalls: totalCalls ?? callLogs.length,
        // Everything else is scoped to the selected report date.
        todayCalls: dayLogs.length,
        answeredCalls: dayLogs.filter(isAnsweredCall).length,
        missedCalls: dayLogs.filter(isMissedCall).length,
        receivedCalls: dayLogs.filter(isInboundCall).length,
        whatsAppConversations: whatsAppConversations.length,
      },
      recentCalls: dayLogs.slice(0, 40),
      whatsAppConversations,
      generatedAt: new Date().toISOString(),
      partial: callLogs.length >= 5000,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load agent summary";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
