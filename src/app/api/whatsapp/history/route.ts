import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import {
  buildLidToPhoneMap,
  getWhatsAppDateRange,
  isWhatsAppLidPhone,
  normalizeWhatsAppPhone,
  resolveConversationKey,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ConversationSummary = {
  phone: string;
  displayPhone: string;
  isWhatsAppLid: boolean;
  lastMessage: string;
  lastDirection: string;
  lastAt: string;
  messageCount: number;
  inboundCount: number;
  outboundCount: number;
};

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const date = url.searchParams.get("date");
    const search = url.searchParams.get("search")?.replace(/\D/g, "") || "";
    const brand = url.searchParams.get("brand")
      ? normalizeCallCenterBrand(url.searchParams.get("brand"))
      : null;

    const supabase = getSupabaseAdmin();

    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing" },
        { status: 500 },
      );
    }

    // ---- Per-agent isolation --------------------------------------------------
    // This history panel is the agent's OWN workspace: a sales agent must see only
    // the conversations they own, never another department's (e.g. the Technical
    // Support line). Managers/admins keep the full brand-wide view. We resolve the
    // set of numbers the caller owns up-front and filter every result path by it.
    const session = readSession(req);
    const uname = String(session?.u || "").toLowerCase();
    const role = String(session?.r || "").toLowerCase();
    const arole = String(session?.ar || "").toLowerCase();
    const isManager =
      role === "admin" || role === "manager" || arole === "manager" || arole === "supervisor";

    let ownedSet: Set<string> | null = null;
    if (!isManager) {
      // Fail closed: an unidentified caller sees nothing rather than everything.
      if (!uname) return NextResponse.json({ ok: true, conversations: [] });
      const { data: owned } = await supabase
        .from("customer_owners")
        .select("customer_phone")
        .eq("owner_username", uname);
      ownedSet = new Set(
        (owned || [])
          .map((o) => normalizeWhatsAppPhone(String((o as { customer_phone?: string }).customer_phone || "")))
          .filter(Boolean),
      );
    }
    const scopeToOwner = (list: ConversationSummary[]) =>
      ownedSet ? list.filter((c) => ownedSet!.has(normalizeWhatsAppPhone(c.phone))) : list;

    let query = supabase
      .from("whatsapp_messages")
      .select("id, customer_phone, body, direction, created_at, wa_message_id")
      .order("created_at", { ascending: false })
      .limit(1000);

    if (search) {
      query = query.or(
        `customer_phone.ilike.%${search}%,body.ilike.%${search}%`,
      );
    } else if (date) {
      const range = getWhatsAppDateRange(date);
      query = query.gte("created_at", range.start).lt("created_at", range.end);
    } else {
      return NextResponse.json(
        { ok: false, error: "date or search is required" },
        { status: 400 },
      );
    }
    if (brand) {
      query = query.eq("raw_payload->>brand", brand);
    }

    const { data, error } = await query;

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    let messages = (data || []) as WhatsAppMessageRow[];

    if (!messages.length && !brand) {
      let convQuery = supabase
        .from("whatsapp_conversations")
        .select("customer_phone, last_message, last_message_at, unread_count, updated_at")
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(200);

      if (search) {
        convQuery = convQuery.ilike("customer_phone", `%${search}%`);
      } else if (date) {
        const range = getWhatsAppDateRange(date);
        convQuery = convQuery
          .gte("last_message_at", range.start)
          .lt("last_message_at", range.end);
      }

      const { data: convRows, error: convError } = await convQuery;
      if (convError) {
        return NextResponse.json({ ok: false, error: convError.message }, { status: 500 });
      }

      const conversations = (convRows || []).map((row) => {
        const phone = normalizeWhatsAppPhone(String(row.customer_phone || ""));
        return {
          phone,
          displayPhone: phone,
          isWhatsAppLid: isWhatsAppLidPhone(phone),
          lastMessage: String(row.last_message || ""),
          lastDirection: (row.unread_count || 0) > 0 ? "inbound" : "outbound",
          lastAt: row.last_message_at || row.updated_at,
          messageCount: 1,
          inboundCount: (row.unread_count || 0) > 0 ? 1 : 0,
          outboundCount: (row.unread_count || 0) > 0 ? 0 : 1,
        } satisfies ConversationSummary;
      });

      return NextResponse.json({
        ok: true,
        conversations: scopeToOwner(conversations),
        source: "whatsapp_conversations",
      });
    }

    if (search) {
      let lidQuery = supabase
        .from("whatsapp_messages")
        .select("id, customer_phone, body, direction, created_at, wa_message_id")
        .eq("direction", "outbound")
        .ilike("wa_message_id", `%${search}@lid%`)
        .limit(50);
      if (brand) {
        lidQuery = lidQuery.eq("raw_payload->>brand", brand);
      }
      const { data: outboundForLids } = await lidQuery;

      if (outboundForLids?.length) {
        const existingIds = new Set(messages.map((row) => row.id));
        for (const row of outboundForLids as WhatsAppMessageRow[]) {
          if (!existingIds.has(row.id)) {
            messages.push(row);
          }
        }
      }
    }

    const lidToPhone = buildLidToPhoneMap(messages);
    const grouped = new Map<string, ConversationSummary>();

    for (const message of messages) {
      const key = resolveConversationKey(message.customer_phone, lidToPhone);
      if (!key) continue;

      if (search) {
        const phoneDigits = String(message.customer_phone || "").replace(/\D/g, "");
        const keyDigits = key.replace(/\D/g, "");
        if (
          !keyDigits.includes(search) &&
          !phoneDigits.includes(search) &&
          !message.body.includes(search)
        ) {
          continue;
        }
      }

      const existing = grouped.get(key);

      if (!existing) {
        grouped.set(key, {
          phone: key,
          displayPhone: key,
          isWhatsAppLid: isWhatsAppLidPhone(key),
          lastMessage: message.body || "",
          lastDirection: message.direction,
          lastAt: message.created_at,
          messageCount: 1,
          inboundCount: message.direction === "inbound" ? 1 : 0,
          outboundCount: message.direction === "outbound" ? 1 : 0,
        });
        continue;
      }

      existing.messageCount += 1;
      if (message.direction === "inbound") existing.inboundCount += 1;
      if (message.direction === "outbound") existing.outboundCount += 1;

      if (new Date(message.created_at).getTime() > new Date(existing.lastAt).getTime()) {
        existing.lastMessage = message.body || "";
        existing.lastDirection = message.direction;
        existing.lastAt = message.created_at;
      }
    }

    const conversations = scopeToOwner(
      [...grouped.values()].sort(
        (a, b) => new Date(b.lastAt).getTime() - new Date(a.lastAt).getTime(),
      ),
    );

    return NextResponse.json({
      ok: true,
      conversations,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch WhatsApp history";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
