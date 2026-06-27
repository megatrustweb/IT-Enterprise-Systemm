import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  buildLidToPhoneMap,
  looksLikeRealWhatsAppPhone,
  normalizeWhatsAppPhone,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveInboundPhone(
  message: WhatsAppMessageRow,
  lidToPhone: Record<string, string>,
) {
  const raw = String(message.customer_phone || "").replace(/\D/g, "");
  if (!raw) return message.customer_phone;

  const normalized = normalizeWhatsAppPhone(raw);
  if (looksLikeRealWhatsAppPhone(normalized)) {
    return normalized;
  }

  if (lidToPhone[raw]) {
    return lidToPhone[raw];
  }

  return message.customer_phone;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const since = url.searchParams.get("since");

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing" },
        { status: 500 },
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    let query = supabase
      .from("whatsapp_messages")
      .select("id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id")
      .eq("direction", "inbound")
      .order("created_at", { ascending: false })
      .limit(50);

    if (since) {
      query = query.gt("created_at", since);
    }

    const { data, error } = await query;

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const inboundRows = (data || []) as WhatsAppMessageRow[];

    const { data: recentOutbound } = await supabase
      .from("whatsapp_messages")
      .select("id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id")
      .eq("direction", "outbound")
      .order("created_at", { ascending: false })
      .limit(500);

    const lidToPhone = buildLidToPhoneMap([
      ...inboundRows,
      ...((recentOutbound || []) as WhatsAppMessageRow[]),
    ]);

    const messages = inboundRows.map((row) => ({
      ...row,
      customer_phone: resolveInboundPhone(row, lidToPhone),
      body: String(row.body || "").trim() || "(no text)",
    }));

    return NextResponse.json({
      ok: true,
      messages,
      serverTime: new Date().toISOString(),
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch inbound WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
