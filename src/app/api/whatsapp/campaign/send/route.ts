import { NextRequest, NextResponse } from "next/server";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { resolveSendInstance, sendEvolutionText, isReplyOnlyInstance } from "@/lib/whatsapp-evolution";
import { lastInboundLineFor } from "@/lib/whatsapp-messages-db";
import { checkReplyOnlyAllowed } from "@/lib/whatsapp-reply-only-gate";
import { checkSendAllowed, randomSendDelayMs } from "@/lib/whatsapp-rate-limit";
import { getOptInStatus } from "@/lib/whatsapp-optin";
import { renderTemplate, type TemplateVars } from "@/lib/whatsapp-template";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/campaign/send  { phone, message, brand?, agentId? }
 * Single campaign send with the STRICT rate limit (hourly + daily). Returns
 * `suggestedDelayMs` — how long the caller (n8n / a batch loop) should wait
 * before the next message, to keep sending human-paced and reduce bans.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      phone?: string;
      message?: string;
      template?: string;
      variables?: TemplateVars;
      brand?: string;
      agentId?: string;
    };

    const phone = normalizeWhatsAppPhone(String(body.phone || ""));
    // A `template` (spintax + variables) renders a unique message per recipient;
    // otherwise fall back to a plain `message`.
    const message = body.template
      ? renderTemplate(body.template, body.variables || {})
      : String(body.message || "").trim();
    const workspaceBrand = body.brand ? normalizeCallCenterBrand(body.brand) : null;

    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });
    if (!message) return NextResponse.json({ ok: false, error: "message or template is required" }, { status: 400 });

    // A customer whose real thread lives on a REPLY-ONLY line (the
    // respond.io-migrated number, or Melsya's own Evolution line) must be
    // answered on that exact line, never on another number from the brand
    // pool — sending from elsewhere opens a second, duplicate conversation row
    // for a customer who already has one (see manual-send/route.ts, which
    // this mirrors, for the 2026-11-12 incident that proved it).
    const inboundLine = await lastInboundLineFor(phone).catch(() => null);
    const sendPool = inboundLine && isReplyOnlyInstance(inboundLine) ? inboundLine : workspaceBrand;

    // A reply-only line never starts a conversation on its own: refuse rather
    // than silently fall back to a different (wrong) number.
    if (sendPool && isReplyOnlyInstance(sendPool)) {
      const gate = await checkReplyOnlyAllowed(phone, sendPool);
      if (!gate.allowed) {
        return NextResponse.json(
          { ok: false, error: gate.reason, reason: "reply_only_window_closed", lastInboundAt: gate.lastInboundAt },
          { status: 403 },
        );
      }
    }

    const instance = await resolveSendInstance(sendPool, phone);
    if (!instance) {
      return NextResponse.json(
        { ok: false, error: "No connected WhatsApp number for this brand. Reconnect it first.", reason: "no_connected_instance" },
        { status: 503 },
      );
    }

    // Opt-in gate: never cold-message someone who never contacted us.
    const optIn = await getOptInStatus(phone);
    if (!optIn.allowedForCampaign) {
      return NextResponse.json(
        {
          ok: false,
          error: `الرقم ${phone} لم يراسلنا من قبل — ممنوع الإرسال البارد (حماية من البلوك). / ${phone} never messaged us — cold sending blocked.`,
          reason: "not_opted_in",
          optIn,
        },
        { status: 403 },
      );
    }

    // Strict: enforce BOTH hourly and daily caps for campaigns.
    const rate = await checkSendAllowed(instance);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: `Rate limit reached (${rate.reason}) for "${instance}".`,
          reason: rate.reason,
          usage: rate.usage,
          limits: rate.limits,
          retryAfterMs: rate.reason === "hourly_cap" ? 60_000 : 3_600_000,
        },
        { status: 429 },
      );
    }

    const evo = await sendEvolutionText(instance, phone, message);
    if (!evo.ok) {
      return NextResponse.json(
        { ok: false, error: evo.error || "send failed", instance },
        { status: evo.status || 502 },
      );
    }

    await saveWhatsAppOutboundEvent({
      customer_phone: phone,
      body: message,
      status: "sent",
      wa_message_id: evo.wa_message_id,
      conversation_id: null,
      lead_id: null,
      call_id: null,
      agent_id: body.agentId || "campaign",
      brand: instance as ReturnType<typeof normalizeCallCenterBrand>,
    });

    return NextResponse.json({
      ok: true,
      instance,
      wa_message_id: evo.wa_message_id,
      // Caller should wait this long before the next campaign message.
      suggestedDelayMs: randomSendDelayMs(rate.limits),
      remaining: { hour: rate.remaining.hour - 1, day: rate.remaining.day - 1 },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "campaign send failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
