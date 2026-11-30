import { createClient } from "@supabase/supabase-js";
import { ensureOdooSupportTicket, archiveModerationOpportunity, type SupportTicketResult } from "@/lib/odoo";
import { setOwner, nextSupportAgent } from "@/lib/customer-owners-db";
import { SUPPORT_DEFAULT_AGENT, isSupportTeam } from "@/lib/whatsapp-support";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { realBrandForInstance } from "@/lib/whatsapp-number-tags";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { pickSupportAgent, openCaseFromHandoff } from "@/lib/support-cases";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Technical Support here is BIRDIE's department — "+966 50 395 9778" and Karim's
 * queue carry no Melsya ticket, ever. The manual transfer button (and the
 * moderation handoff route) take no brand at all, so this checks the customer's
 * ACTUAL current line before moving anyone: a resolved brand other than Birdie
 * refuses the handoff instead of dumping a Melsya customer into a support queue
 * that was never built to work it.
 */
async function isBirdieCustomer(phone: string): Promise<boolean> {
  const supabase = admin();
  if (!supabase) return true; // fail open: never block a handoff over a missing env var
  const normalized = normalizeWhatsAppPhone(phone);
  const { data } = await supabase
    .from("whatsapp_conversations")
    .select("instance")
    .eq("customer_phone", normalized)
    .maybeSingle();
  const brand = realBrandForInstance((data as { instance?: string } | null)?.instance);
  return !brand || brand === "birdie";
}

/**
 * Who owns this customer RIGHT NOW, before support takes over — the sales/
 * moderation agent "Resolved" has to hand the case back to. Stored on the
 * customer_owners row itself (previous_owner_*) since that is the one place
 * every handoff path already writes to; no separate history table to join.
 */
async function rememberOwnerBeforeHandoff(phone: string): Promise<void> {
  const supabase = admin();
  if (!supabase) return;
  const normalized = normalizeWhatsAppPhone(phone);
  const { data } = await supabase
    .from("customer_owners")
    .select("owner_username, owner_name")
    .eq("customer_phone", normalized)
    .maybeSingle();
  const prev = data as { owner_username?: string | null; owner_name?: string | null } | null;
  // Nothing to remember (customer had no owner yet) or they're already support's
  // own case (don't let a second handoff overwrite the real original owner).
  // Checked by TEAM, not by a single hardcoded agent — support now round-robins
  // across everyone on the team, so "already with support" must mean any of them.
  if (!prev?.owner_username) return;
  const { data: prevAgent } = await getAgentByUsername(prev.owner_username);
  if (isSupportTeam(prevAgent?.team)) return;
  await supabase
    .from("customer_owners")
    .update({
      previous_owner_username: prev.owner_username,
      previous_owner_name: prev.owner_name ?? null,
      handed_off_at: new Date().toISOString(),
    })
    .eq("customer_phone", normalized);
}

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
  /** The call-center agent who pressed "To Support" — Solved hands the case back to them. */
  sentBy?: { username: string; name: string | null } | null;
}): Promise<SupportTicketResult & { moved?: boolean; supportAgent?: string | null }> {
  if (!(await isBirdieCustomer(opts.phone))) {
    return { created: false };
  }
  await rememberOwnerBeforeHandoff(opts.phone).catch(() => null);
  const ticket = await ensureOdooSupportTicket({
    phone: opts.phone,
    name: opts.name ?? null,
    message: opts.message || "🔀 تحويل من المبيعات — العميل طلب دعم فني",
  });
  // MC-SUP-01: online + not on break + the manager's distribution mode; the old
  // least-loaded pick only when the support tables are not there (never in practice).
  const picked = await pickSupportAgent().catch(() => null);
  const supportAgent = picked
    ? { username: picked.username, name: picked.name }
    : await nextSupportAgent().catch(() => ({ username: SUPPORT_DEFAULT_AGENT, name: null }));
  const owned = await setOwner(opts.phone, supportAgent.username, opts.name).catch(() => null);
  await archiveModerationOpportunity(opts.phone).catch(() => null);
  await openCaseFromHandoff({
    phone: opts.phone,
    name: opts.name ?? null,
    sentBy: opts.sentBy ?? null,
    agent: { username: supportAgent.username, name: supportAgent.name },
  }).catch((err) => console.warn("[support-handoff] case not opened:", err instanceof Error ? err.message : err));
  // "moved" is what the agent cares about: the chat is with support now, whether or
  // not Odoo managed to open its ticket (Odoo has been unreachable since 11 Nov).
  return { ...ticket, moved: Boolean(owned?.ok), supportAgent: supportAgent.username };
}

/**
 * "Resolved" — the support agent is done; hand the customer back to whichever
 * sales/moderation agent owned them before the handoff. Fails loudly (false)
 * when there is nothing to hand back to, e.g. the case predates this feature
 * or the customer never had an owner — the caller/UI decides what to tell the
 * agent rather than this silently leaving the case with support.
 */
export async function resolveSupportCase(
  phoneInput: string,
): Promise<{ ok: boolean; reason?: string; owner?: string | null }> {
  const supabase = admin();
  if (!supabase) return { ok: false, reason: "no_db" };
  const phone = normalizeWhatsAppPhone(phoneInput);
  if (!phone) return { ok: false, reason: "invalid_phone" };

  const { data } = await supabase
    .from("customer_owners")
    .select("previous_owner_username, previous_owner_name")
    .eq("customer_phone", phone)
    .maybeSingle();
  const prevUsername = (data as { previous_owner_username?: string | null } | null)?.previous_owner_username;
  const prevName = (data as { previous_owner_name?: string | null } | null)?.previous_owner_name ?? null;
  if (!prevUsername) return { ok: false, reason: "no_previous_owner" };

  const { error } = await supabase
    .from("customer_owners")
    .update({
      owner_username: prevUsername,
      owner_name: prevName,
      assigned_by: "support-resolved",
      previous_owner_username: null,
      previous_owner_name: null,
      handed_off_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("customer_phone", phone);
  if (error) return { ok: false, reason: error.message };
  return { ok: true, owner: prevUsername };
}
