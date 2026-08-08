import { NextResponse, type NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeCallCenterBrand, type CallCenterBrand } from "@/lib/call-center-workspaces";
import { readSession, canReadSupport } from "@/lib/session";
import { SUPPORT_TEAM, isSupportInstance } from "@/lib/whatsapp-support";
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

async function collectLinkedLids(
  supabase: SupabaseClient,
  phone: string,
  brand?: CallCenterBrand | null,
) {
  const normalized = normalizeWhatsAppPhone(phone);
  const digits = normalized.replace(/\D/g, "");
  const lids = new Set<string>();

  if (isWhatsAppLidPhone(normalized)) {
    lids.add(digits);
  }

  let outboundQuery = supabase
    .from("whatsapp_messages")
    .select("customer_phone, wa_message_id")
    .eq("direction", "outbound")
    .eq("customer_phone", normalized);
  if (brand) {
    outboundQuery = outboundQuery.eq("raw_payload->>brand", brand);
  }
  const { data: outboundRows } = await outboundQuery;

  for (const row of outboundRows || []) {
    const lid = extractLidFromWaMessageId(row.wa_message_id);
    if (lid) lids.add(lid);
  }

  return { normalized, lids: [...lids] };
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const phone = url.searchParams.get("phone");
    // Reading a thread by phone bypasses the inbox list entirely, so the support
    // wall has to be re-applied here — otherwise anyone who knows a customer's
    // number could pull their support conversation straight out of this route.
    const session = readSession(req);
    const supportAllowed = canReadSupport(session);
    const supportScope = String(url.searchParams.get("scope") || "").toLowerCase() === SUPPORT_TEAM;
    const brand = url.searchParams.get("brand")
      ? normalizeCallCenterBrand(url.searchParams.get("brand"))
      : null;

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

    const { normalized, lids } = await collectLinkedLids(supabase, phone, brand);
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

    // Fetch the NEWEST 500 messages (descending), then reverse for display.
    // A busy WhatsApp group can hold thousands of messages; ordering ascending
    // and capping at 500 would return the OLDEST 500 and hide every recent one
    // (the thread would freeze months in the past). Descending keeps it live.
    let query = supabase
      .from("whatsapp_messages")
      .select(
        "id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id, raw_payload",
      )
      .or(orFilter)
      .order("created_at", { ascending: false })
      .limit(500);
    if (brand) {
      query = query.eq("raw_payload->>brand", brand);
    }
    const { data, error } = await query;

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    // Partition the thread by line. The support workspace asks for support only;
    // everyone else gets everything EXCEPT support.
    const instanceOf = (row: WhatsAppMessageRow) =>
      (row.raw_payload as { instance?: string } | null)?.instance ?? null;

    let messages = (data || []) as WhatsAppMessageRow[];
    if (supportScope && supportAllowed) {
      messages = messages.filter((m) => isSupportInstance(instanceOf(m)));
    } else if (!supportAllowed) {
      messages = messages.filter((m) => !isSupportInstance(instanceOf(m)));
    }

    // DB gave us newest-first; flip to chronological order for the thread UI.
    messages.reverse();

    return NextResponse.json({
      ok: true,
      phone: normalized,
      messages,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
