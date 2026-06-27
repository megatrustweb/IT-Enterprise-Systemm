import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  extractLidFromWaMessageId,
  isWhatsAppLidPhone,
  normalizeWhatsAppPhone,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

async function collectLinkedLids(supabase: SupabaseClient, phone: string) {
  const normalized = normalizeWhatsAppPhone(phone);
  const digits = normalized.replace(/\D/g, "");
  const lids = new Set<string>();

  if (isWhatsAppLidPhone(normalized)) {
    lids.add(digits);
  }

  const { data: outboundRows } = await supabase
    .from("whatsapp_messages")
    .select("customer_phone, wa_message_id")
    .eq("direction", "outbound")
    .eq("customer_phone", normalized);

  for (const row of outboundRows || []) {
    const lid = extractLidFromWaMessageId(row.wa_message_id);
    if (lid) lids.add(lid);
  }

  return { normalized, lids: [...lids] };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const phone = url.searchParams.get("phone");

    if (!phone) {
      return NextResponse.json(
        { ok: false, error: "phone is required" },
        { status: 400 },
      );
    }

    const supabase = getSupabaseAdmin();

    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing" },
        { status: 500 },
      );
    }

    const { normalized, lids } = await collectLinkedLids(supabase, phone);
    const phoneFilters = new Set<string>([
      normalized,
      phone.replace(/\D/g, ""),
      ...lids,
    ]);

    const orFilter = [...phoneFilters]
      .filter(Boolean)
      .map((value) => `customer_phone.eq.${value}`)
      .join(",");

    if (!orFilter) {
      return NextResponse.json(
        { ok: false, error: "Invalid phone number" },
        { status: 400 },
      );
    }

    const { data, error } = await supabase
      .from("whatsapp_messages")
      .select(
        "id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id",
      )
      .or(orFilter)
      .order("created_at", { ascending: true })
      .limit(500);

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      phone: normalized,
      messages: (data || []) as WhatsAppMessageRow[],
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
