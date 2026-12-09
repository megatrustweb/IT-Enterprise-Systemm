import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { SERVICE_WINDOW_MS } from "@/lib/whatsapp-service-window";

/**
 * The customer-writes-first lock for a reply-only line.
 *
 * The number brought back from respond.io may ANSWER and nothing else. It is
 * paired through WhatsApp's linked-devices channel, which Meta bans numbers for
 * when they message people who did not ask to be messaged — and this one number
 * carries a year of history and 10,707 conversations, so a ban on it is not a
 * number we can replace.
 *
 * Choosing the number pool already makes a cold send impossible: no brand pool
 * contains this line, so no campaign and no automation can reach it. This is the
 * second lock, at the moment of sending, for the one path a human controls — an
 * agent typing into a thread. It asks the only question that matters: did this
 * customer write to US, on THIS number, recently enough that a reply is a reply
 * and not an intrusion?
 *
 * The window is the same 24 hours the inbox already shows agents for the official
 * API, so there is one rule to understand rather than two.
 *
 * This gate FAILS CLOSED. Everywhere else in the app a database hiccup lets the
 * send through, because blocking an agent is worse than a late message. Here the
 * cost is reversed: if we cannot prove the customer wrote first, sending anyway
 * risks the line itself.
 */

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** The spellings `direction` has carried across the providers and the import. */
const INBOUND_VALUES = ["inbound", "Inbound", "INBOUND", "incoming", "Incoming"];

export type ReplyOnlyGate = {
  allowed: boolean;
  /** When the customer last wrote on this line, if ever. */
  lastInboundAt: string | null;
  /** Arabic first — this reaches the agent as-is. */
  reason?: string;
};

export async function checkReplyOnlyAllowed(
  phoneInput: string,
  instance: string,
  /**
   * anyAge: skip the 24-hour limit — the customer only has to have written on
   * this line at some point. Passed by manual-send alone, for a line flagged
   * `free_reply` in evolution-lines.json; campaign paths never pass it.
   */
  opts: { anyAge?: boolean } = {},
): Promise<ReplyOnlyGate> {
  const phone = normalizeWhatsAppPhone(String(phoneInput || "")) || String(phoneInput || "").replace(/\D/g, "");
  if (!phone) {
    return { allowed: false, lastInboundAt: null, reason: "رقم غير صالح" };
  }

  const supabase = admin();
  if (!supabase) {
    return {
      allowed: false,
      lastInboundAt: null,
      reason: "تعذّر التحقق من آخر رسالة من العميل — الإرسال من هذا الرقم موقوف لحماية الخط",
    };
  }

  const { data, error } = await supabase
    .from("whatsapp_messages")
    .select("created_at")
    .eq("customer_phone", phone)
    .eq("raw_payload->>instance", instance)
    .in("direction", INBOUND_VALUES)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error) {
    return {
      allowed: false,
      lastInboundAt: null,
      reason: "تعذّر التحقق من آخر رسالة من العميل — الإرسال من هذا الرقم موقوف لحماية الخط",
    };
  }

  const lastInboundAt = data?.[0]?.created_at ? String(data[0].created_at) : null;
  if (!lastInboundAt) {
    return {
      allowed: false,
      lastInboundAt: null,
      reason: "العميل لم يراسلنا على هذا الرقم — لا يمكن بدء محادثة منه، انتظر رسالته أولاً",
    };
  }

  if (opts.anyAge) {
    return { allowed: true, lastInboundAt };
  }

  const age = Date.now() - new Date(lastInboundAt).getTime();
  if (age > SERVICE_WINDOW_MS) {
    return {
      allowed: false,
      lastInboundAt,
      reason: "مرّ أكثر من 24 ساعة على آخر رسالة من العميل — انتظر رسالة جديدة منه قبل الرد",
    };
  }

  return { allowed: true, lastInboundAt };
}
