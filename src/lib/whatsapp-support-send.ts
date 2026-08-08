import { resolveWhatsAppSend, sendWhatsAppText } from "@/lib/whatsapp-send";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { SUPPORT_TEAM } from "@/lib/whatsapp-support";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

/**
 * Send a transactional support message (auto-ack, CSAT survey, thank-you) on the
 * Birdie support line and record it so it shows in the system inbox. These are
 * single, event-triggered messages — NOT bulk — so they intentionally skip the
 * agent cooldown that guards manual conversations. Best-effort: returns false on
 * any failure and never throws.
 */
export async function sendSupportText(
  phone: string,
  text: string,
  opts?: { agentId?: string },
): Promise<boolean> {
  try {
    const to = normalizeWhatsAppPhone(phone) || String(phone || "").replace(/\D/g, "");
    const message = String(text || "").trim();
    if (!to || !message) return false;

    const target = await resolveWhatsAppSend(SUPPORT_TEAM, to);
    if (!target) return false;

    const evo = await sendWhatsAppText(target, to, message);
    if (!evo.ok) return false;

    await saveWhatsAppOutboundEvent({
      customer_phone: to,
      body: message,
      status: "sent",
      wa_message_id: evo.wa_message_id,
      conversation_id: null,
      lead_id: null,
      call_id: null,
      agent_id: opts?.agentId || "support-bot",
      brand: target.numberKey as never,
      raw_payload: { instance: target.numberKey, source: "support_bot" },
    });
    return true;
  } catch {
    return false;
  }
}
