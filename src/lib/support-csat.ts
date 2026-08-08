import {
  listClosedTicketsNeedingCsat,
  markCsatSent,
  findPendingCsatTicketByPhone,
  recordCsatRating,
} from "@/lib/odoo";
import { sendSupportText } from "@/lib/whatsapp-support-send";

const SURVEY = (ticketNumber: string) =>
  `شكراً لتواصلك مع الدعم الفني 🙏\n` +
  `تم إغلاق تذكرتك ${ticketNumber}. قيّم خدمتنا من فضلك:\n` +
  `⭐ ابعت رقم من 1 (غير راضٍ) إلى 5 (ممتاز).`;

const THANKS = "شكراً لتقييمك 🌟 رأيك بيساعدنا نطوّر خدمتنا دائماً.";

/**
 * Send the satisfaction survey for every recently-closed ticket that hasn't been
 * surveyed yet. Driven by a cron hitting /api/support/csat/scan. State lives on
 * the ticket (x_csat_state) so this is naturally idempotent.
 */
export async function sendCsatSurveys(): Promise<{ sent: number }> {
  const tickets = await listClosedTicketsNeedingCsat(20);
  let sent = 0;
  for (const t of tickets) {
    const ok = await sendSupportText(t.phone, SURVEY(t.number), { agentId: "csat-bot" });
    // Mark as sent even if the send was skipped/failed, so a permanently
    // unreachable number never wedges the scan on the same ticket forever.
    await markCsatSent(t.id);
    if (ok) sent += 1;
  }
  return { sent };
}

/**
 * Interpret a lone "1-5" reply as a rating for this customer's just-closed
 * ticket. Returns true when it was recorded (so the webhook can thank them and
 * skip treating the digit as a normal support message).
 */
export async function recordCsatReply(phone: string, digit: number): Promise<boolean> {
  if (!(digit >= 1 && digit <= 5)) return false;
  const pending = await findPendingCsatTicketByPhone(phone);
  if (!pending) return false;
  await recordCsatRating(pending.id, digit);
  await sendSupportText(phone, THANKS, { agentId: "csat-bot" });
  return true;
}
