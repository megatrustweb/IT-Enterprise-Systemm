import { NextResponse, type NextRequest } from "next/server";
import { verifyEmbedToken } from "@/lib/wa-embed-token";
import { SUPPORT_TEAM } from "@/lib/whatsapp-support";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { resolveWhatsAppSend, sendWhatsAppText, isWhatsAppConfigured } from "@/lib/whatsapp-send";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { checkSendCooldown, cooldownMessage } from "@/lib/whatsapp-send-cooldown";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reply to a customer on the support WhatsApp line, authorised by a signed embed
 * token (see wa-embed-token). Used by the Odoo ticket iframe so a support agent
 * can answer from inside Odoo — the reply goes out on the Birdie support number
 * and is saved to Supabase, so it also shows up in the system inbox.
 *
 * Always sends on the SUPPORT pool; the token phone is the only allowed recipient
 * (a caller cannot retarget another customer).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const { phone, exp, t, message, agentName } = body || {};

    const authedPhone = verifyEmbedToken(phone, exp, t);
    if (!authedPhone) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const text = String(message || "").trim();
    if (!text) {
      return NextResponse.json({ ok: false, error: "message is required" }, { status: 400 });
    }

    const resolvedPhone = normalizeWhatsAppPhone(authedPhone) || authedPhone;

    // Same anti-ban cooldown the inbox enforces (1h unless the customer replied).
    const cooldown = await checkSendCooldown(resolvedPhone);
    if (!cooldown.allowed) {
      const msg = cooldownMessage(cooldown.remainingMinutes);
      return NextResponse.json(
        { ok: false, reason: "cooldown", remainingMinutes: cooldown.remainingMinutes, error: msg },
        { status: 429 },
      );
    }

    const target = await resolveWhatsAppSend(SUPPORT_TEAM, resolvedPhone);
    if (!target) {
      const err = isWhatsAppConfigured()
        ? "رقم الدعم غير متصل حالياً — أعد ربطه من لوحة التحكم."
        : "WhatsApp is not configured.";
      return NextResponse.json({ ok: false, error: err, reason: "no_connected_instance" }, { status: 503 });
    }

    const evo = await sendWhatsAppText(target, resolvedPhone, text);
    if (!evo.ok) {
      return NextResponse.json(
        { ok: false, error: evo.error || "WhatsApp send failed", via: target.provider },
        { status: evo.status || 502 },
      );
    }

    const saved = await saveWhatsAppOutboundEvent({
      customer_phone: resolvedPhone,
      body: text,
      status: "sent",
      wa_message_id: evo.wa_message_id,
      conversation_id: null,
      lead_id: null,
      call_id: null,
      agent_id: agentName ? String(agentName) : "odoo",
      brand: target.numberKey as never,
      raw_payload: { instance: target.numberKey, source: "odoo_embed" },
    });

    return NextResponse.json({
      ok: true,
      via: target.provider,
      wa_message_id: evo.wa_message_id,
      status: saved.message?.status ?? "sent",
    });
  } catch (error: unknown) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "send failed" },
      { status: 500 },
    );
  }
}
