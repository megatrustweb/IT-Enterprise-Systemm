import { ensureOdooSupportTicket, archiveModerationOpportunity, type SupportTicketResult } from "@/lib/odoo";
import { setOwner } from "@/lib/customer-owners-db";
import { SUPPORT_DEFAULT_AGENT } from "@/lib/whatsapp-support";

/**
 * Keywords that mark a sales/moderation message as actually a TECHNICAL-SUPPORT
 * request — used to auto-route the customer to the support department.
 */
export const SUPPORT_HANDOFF_KEYWORDS =
  /عطل|عطلان|عطلانه|بايظ|باظ|مش\s*شغال|مش\s*بيشتغل|مش\s*راضي\s*يشتغل|مشكل|صيان|ضمان|إصلاح|اصلاح|تلف|خربان|فيه\s*عيب|عيب\s*في|رجّع|ارجاع|استبدال|مبيفتحش|مش\s*بيفتح|بطل\s*يشتغل/i;

/**
 * Move a customer from sales/moderation to Technical Support: open (or reuse)
 * their Odoo helpdesk ticket, hand the WhatsApp conversation to the support
 * agent, and close their open moderation opportunity. Best-effort; returns the
 * ticket result (created + number) when available.
 */
export async function handoffToSupport(opts: {
  phone: string;
  name?: string | null;
  message?: string | null;
}): Promise<SupportTicketResult> {
  const ticket = await ensureOdooSupportTicket({
    phone: opts.phone,
    name: opts.name ?? null,
    message: opts.message || "🔀 تحويل من المبيعات — العميل طلب دعم فني",
  });
  await setOwner(opts.phone, SUPPORT_DEFAULT_AGENT, opts.name).catch(() => null);
  await archiveModerationOpportunity(opts.phone).catch(() => null);
  return ticket;
}
