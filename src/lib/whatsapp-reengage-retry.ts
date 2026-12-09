/**
 * When Meta refuses a message for being outside the 24h window, re-send it as an
 * approved template instead of letting it disappear.
 *
 * 582 messages to 336 different customers have failed this way with code 131047.
 * The agent saw "sent" in their thread and moved on; the customer got nothing.
 * The templates that fix it have been APPROVED on the account the whole time —
 * nobody knew to reach for them, because the failure only shows up minutes later
 * in a webhook nobody reads.
 *
 * Why here and not at send time: Meta ACCEPTS these messages. The POST returns
 * 200 with a wa_message_id, and the refusal arrives later as a failed status.
 * There is no synchronous error to catch, so the only place that knows is the
 * status webhook.
 *
 * ── The danger ──────────────────────────────────────────────────────────────
 * Automatic sending in reaction to a failure is one bad branch away from a loop
 * that empties the 250/day allowance in minutes and spams real customers while
 * doing it. Every guard below is a stop, and all of them fail CLOSED: anything
 * unreadable, unknown or over a limit means "do not send". A retry that does not
 * happen costs one follow-up. A loop costs the account.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { resolveWhatsAppSend, sendWhatsAppTemplate } from "@/lib/whatsapp-send";
import { isReplyOnlyInstance } from "@/lib/whatsapp-evolution";
import { lastInboundLineFor } from "@/lib/whatsapp-messages-db";
import { buildTemplateComponents } from "@/lib/whatsapp-cloud";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

/** Meta's code for "more than 24 hours since the customer last replied". */
export const RE_ENGAGEMENT_CODE = 131047;

/**
 * Off unless a template name is configured. Deliberately opt-in: deploying this
 * file with no env set changes nothing at all, so the deploy can be proven quiet
 * before the behaviour is switched on.
 */
const TEMPLATE = (process.env.WA_REENGAGE_TEMPLATE || "").trim();
const LANGUAGE = (process.env.WA_REENGAGE_LANG || "ar").trim();

/**
 * A ceiling on how many of these go out in a day. The account sends at most 250
 * business-initiated conversations per 24h, and those belong to agents working
 * live leads — an automatic process must never be the reason one of them is
 * refused. 60 is a quarter of the allowance.
 */
const DAILY_CAP = Number(process.env.WA_REENGAGE_DAILY_CAP || 60);

/** One automatic follow-up per customer per day, however many sends failed. */
const COOLDOWN_HOURS = Number(process.env.WA_REENGAGE_COOLDOWN_HOURS || 20);

const FALLBACK_NAME = "عميلنا العزيز";

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * One shape rather than a discriminated union: the project compiles with
 * `strict: false`, and without strictNullChecks a `sent: true | false`
 * discriminant does not narrow, so the union would only produce type errors at
 * every call site without buying any safety.
 */
export type RetryOutcome = {
  sent: boolean;
  /** Why it did not send. Present whenever `sent` is false. */
  reason?: string;
  phone?: string;
  waMessageId?: string | null;
};

const skip = (reason: string): RetryOutcome => ({ sent: false, reason });

/** Is this status failure the one we can actually do something about? */
export function isReEngagementFailure(code: number | null | undefined): boolean {
  return Number(code) === RE_ENGAGEMENT_CODE;
}

/**
 * Re-send a 131047 failure as a template. Returns why it did not send rather
 * than a bare false, because "nothing happened" is the state this whole feature
 * exists to make readable.
 *
 * Never throws: the caller is a webhook that must answer Meta 200 regardless.
 */
export async function retryAsTemplate(waMessageId: string): Promise<RetryOutcome> {
  try {
    if (!TEMPLATE) return skip("disabled (WA_REENGAGE_TEMPLATE not set)");
    if (!waMessageId) return skip("no wa_message_id on the failed status");

    const supabase = getSupabaseAdmin();
    if (!supabase) return skip("no database");

    // ── 1. The message that failed ──────────────────────────────────────────
    const { data: failed } = await supabase
      .from("whatsapp_messages")
      .select("id, customer_phone, body, agent_id, agent_name, raw_payload, created_at")
      .eq("wa_message_id", waMessageId)
      .maybeSingle();
    if (!failed?.customer_phone) return skip("original message not in the database");

    const raw = (failed.raw_payload || {}) as Record<string, unknown>;

    // ── 2. Loop guard ───────────────────────────────────────────────────────
    // A template send that fails must never produce another template send. Two
    // independent marks are checked because this is the branch that, if wrong,
    // runs until the allowance is gone.
    if (raw.template) return skip("original was already a template");
    if (raw.auto_reengage) return skip("original was already an automatic follow-up");

    const phone = normalizeWhatsAppPhone(String(failed.customer_phone)) ||
      String(failed.customer_phone).replace(/\D/g, "");
    if (!phone) return skip("unreadable phone number");

    // ── 3. One per customer per cooldown ────────────────────────────────────
    const since = new Date(Date.now() - COOLDOWN_HOURS * 3600_000).toISOString();
    const { data: recent, error: recentError } = await supabase
      .from("whatsapp_messages")
      .select("id")
      .eq("customer_phone", phone)
      .eq("direction", "outbound")
      .gte("created_at", since)
      .contains("raw_payload", { auto_reengage: true })
      .limit(1);
    // A failed lookup is not an empty lookup. If we cannot prove this customer
    // has had none recently, assume they have.
    if (recentError) return skip(`cooldown check failed: ${recentError.message}`);
    if (recent && recent.length) return skip("customer already had one in the last " + COOLDOWN_HOURS + "h");

    // ── 4. Daily ceiling, so agents keep their share of the 250 ─────────────
    const midnight = new Date();
    midnight.setUTCHours(0, 0, 0, 0);
    const { count, error: countError } = await supabase
      .from("whatsapp_messages")
      .select("id", { count: "exact", head: true })
      .eq("direction", "outbound")
      .gte("created_at", midnight.toISOString())
      .contains("raw_payload", { auto_reengage: true });
    // Same rule: an unknown count is not a low count. Without a number we have
    // no ceiling at all, which is the one state this guard exists to prevent.
    if (countError || count === null || count === undefined) {
      return skip(`daily count unavailable: ${countError?.message || "no count returned"}`);
    }
    if (count >= DAILY_CAP) return skip(`daily cap reached (${DAILY_CAP})`);

    // ── 5. A line that can actually send a template ─────────────────────────
    // A customer whose real thread lives on a REPLY-ONLY Evolution line (the
    // respond.io-migrated number, or Melsya's own Evolution line) must never
    // be retried on a different number — that would open a second, duplicate
    // conversation row for a customer who already has one (see
    // manual-send/route.ts, which this mirrors). Forcing onto that exact line
    // here naturally still fails the Cloud-only check right below, since a
    // reply-only line is always Evolution — which is correct: a customer like
    // that cannot receive an automatic template retry at all, only a human
    // reply on their own line.
    const instance = typeof raw.instance === "string" ? raw.instance : undefined;
    const inboundLine = await lastInboundLineFor(phone).catch(() => null);
    const sendPool = inboundLine && isReplyOnlyInstance(inboundLine) ? inboundLine : undefined;
    const target = await resolveWhatsAppSend(sendPool, phone);
    if (!target) return skip("no WhatsApp line available");
    if (target.provider !== "cloud") return skip("line is not Cloud API — templates need Cloud");

    // ── 6. The customer's name, or a greeting that reads properly without it ─
    const { data: conversation } = await supabase
      .from("whatsapp_conversations")
      .select("customer_name")
      .eq("customer_phone", phone)
      .maybeSingle();
    const name = String(conversation?.customer_name || "").trim() || FALLBACK_NAME;

    // ── 7. Send ─────────────────────────────────────────────────────────────
    const sent = await sendWhatsAppTemplate(
      target,
      phone,
      TEMPLATE,
      LANGUAGE,
      buildTemplateComponents([name]),
    );
    if (!sent.ok) return skip(`template send refused: ${sent.error || "unknown"}`);

    // ── 8. Put it in the thread, marked, so the agent sees what went out ────
    await saveWhatsAppOutboundEvent({
      customer_phone: phone,
      body: `🔄 تم إرسال قالب متابعة تلقائياً (الرسالة السابقة تجاوزت 24 ساعة)`,
      status: "sent",
      wa_message_id: sent.wa_message_id,
      conversation_id: null,
      lead_id: null,
      call_id: null,
      agent_id: failed.agent_id || null,
      brand: null,
      raw_payload: {
        instance: instance ?? target.numberKey,
        template: TEMPLATE,
        template_lang: LANGUAGE,
        auto_reengage: true,
        replaced_wa_message_id: waMessageId,
      },
    });

    return { sent: true, phone, waMessageId: sent.wa_message_id };
  } catch (err) {
    return skip(`error: ${err instanceof Error ? err.message : String(err)}`);
  }
}
