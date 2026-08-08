import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyEmbedToken } from "@/lib/wa-embed-token";
import { isSupportInstance } from "@/lib/whatsapp-support";
import {
  extractLidFromWaMessageId,
  isWhatsAppLidPhone,
  normalizeWhatsAppPhone,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The support half of a customer's WhatsApp thread, authorised ONLY by a signed
 * embed token (see wa-embed-token). This is what the Odoo ticket iframe reads —
 * it never carries a system session, so the token IS the access decision, and it
 * is scoped to the one phone it was signed for.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const phoneParam = url.searchParams.get("phone");
  const exp = url.searchParams.get("exp");
  const t = url.searchParams.get("t");

  const authedPhone = verifyEmbedToken(phoneParam, exp, t);
  if (!authedPhone) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const supabase = admin();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "server not configured" }, { status: 500 });
  }

  const normalized = normalizeWhatsAppPhone(authedPhone) || authedPhone;

  // Collect any LID aliases so a thread stored under a @lid id is still found.
  const lids = new Set<string>();
  if (isWhatsAppLidPhone(normalized)) lids.add(normalized.replace(/\D/g, ""));
  const { data: outbound } = await supabase
    .from("whatsapp_messages")
    .select("wa_message_id")
    .eq("direction", "outbound")
    .eq("customer_phone", normalized);
  for (const row of outbound || []) {
    const lid = extractLidFromWaMessageId(row.wa_message_id);
    if (lid) lids.add(lid);
  }

  const phoneFilters = new Set<string>([normalized, authedPhone, ...lids]);
  const orFilter = [...phoneFilters]
    .filter(Boolean)
    .map((v) => `customer_phone.eq.${v}`)
    .join(",");

  // Newest 500, then reverse — a busy customer/group thread can hold thousands of
  // rows; ascending+limit would freeze the view in the distant past.
  const { data, error } = await supabase
    .from("whatsapp_messages")
    .select("id, customer_phone, body, created_at, direction, status, wa_message_id, raw_payload")
    .or(orFilter)
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  // Support scope only — this embed is the after-sales support line, never the
  // customer's sales threads on other numbers.
  const instanceOf = (row: WhatsAppMessageRow) =>
    (row.raw_payload as { instance?: string } | null)?.instance ?? null;
  const messages = ((data || []) as WhatsAppMessageRow[])
    .filter((m) => isSupportInstance(instanceOf(m)))
    .reverse();

  return NextResponse.json({ ok: true, phone: normalized, messages });
}
