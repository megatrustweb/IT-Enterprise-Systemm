import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { upsertWhatsAppConversation } from "@/lib/whatsapp-messages-db";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Auto-catch: when an AGENT messages a customer, register that customer under the
 * agent (ownership) — but ONLY if the customer has no owner yet. Never steals a
 * customer already owned by another agent.
 */
export async function autoCatchOwner(
  phoneInput: string,
  agentUsername: string | null | undefined,
  agentName?: string | null,
): Promise<{ caught: boolean; owner: string | null }> {
  const username = String(agentUsername || "").trim().toLowerCase();
  const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
  if (!username || !phone) return { caught: false, owner: null };

  // Only real registered agents catch (skip admin / "campaign" / unknown senders).
  const { data: agent } = await getAgentByUsername(username);
  if (!agent) return { caught: false, owner: null };

  const supabase = admin();
  if (!supabase) return { caught: false, owner: null };

  const { data: existing } = await supabase
    .from("customer_owners")
    .select("owner_username")
    .eq("customer_phone", phone)
    .maybeSingle();

  // Already owned by someone -> leave it.
  if (existing?.owner_username) {
    return { caught: false, owner: existing.owner_username };
  }

  const nowIso = new Date().toISOString();
  await supabase.from("customer_owners").upsert(
    {
      customer_phone: phone,
      owner_username: agent.username,
      owner_name: agent.display_name,
      line_brand: agent.brand ?? null,
      assigned_by: agent.username,
      first_contact_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "customer_phone" },
  );

  return { caught: true, owner: agent.username };
}

/**
 * Force-assign a customer phone to an agent (admin action — overrides any current
 * owner). Used when a lead is assigned to an agent so it surfaces in their inbox.
 */
export async function setOwner(
  phoneInput: string,
  agentUsername: string | null | undefined,
  customerName?: string | null,
): Promise<{ ok: boolean; owner: string | null }> {
  const username = String(agentUsername || "").trim().toLowerCase();
  const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
  if (!username || !phone) return { ok: false, owner: null };

  const { data: agent } = await getAgentByUsername(username);
  const supabase = admin();
  if (!supabase) return { ok: false, owner: null };

  const nowIso = new Date().toISOString();
  const { error } = await supabase.from("customer_owners").upsert(
    {
      customer_phone: phone,
      owner_username: agent?.username || username,
      owner_name: agent?.display_name || username,
      line_brand: agent?.brand ?? null,
      customer_name: customerName || null,
      assigned_by: agent?.username || username,
      updated_at: nowIso,
    },
    { onConflict: "customer_phone" },
  );

  if (error) return { ok: false, owner: null };
  return { ok: true, owner: agent?.username || username };
}

/**
 * Manager control: move EVERY customer owned by one agent to another agent (e.g.
 * when an agent leaves or is paused). Returns how many customers were moved.
 */
export async function reassignAllOwnership(
  fromUsername: string,
  toUsername: string,
): Promise<{ ok: boolean; moved: number; error?: string }> {
  const from = String(fromUsername || "").trim().toLowerCase();
  const to = String(toUsername || "").trim().toLowerCase();
  if (!from || !to) return { ok: false, moved: 0, error: "from and to are required" };
  if (from === to) return { ok: false, moved: 0, error: "from and to must differ" };

  const { data: toAgent } = await getAgentByUsername(to);
  if (!toAgent) return { ok: false, moved: 0, error: "target agent not found" };

  const supabase = admin();
  if (!supabase) return { ok: false, moved: 0, error: "Supabase not configured" };

  const { data, error } = await supabase
    .from("customer_owners")
    .update({
      owner_username: toAgent.username,
      owner_name: toAgent.display_name,
      line_brand: toAgent.brand ?? null,
      assigned_by: "manager",
      updated_at: new Date().toISOString(),
    })
    .eq("owner_username", from)
    .select("customer_phone");

  if (error) return { ok: false, moved: 0, error: error.message };
  return { ok: true, moved: (data || []).length };
}

/**
 * Surface an assigned lead in the agent's WhatsApp inbox: set the agent as owner
 * of the phone and seed a conversation row, so the lead shows up in MegaChat and
 * the agent can message the customer after the call. Best-effort (never throws).
 */
export async function seedAssignedLeadIntoWhatsApp(input: {
  phone: string;
  name?: string | null;
  agentUsername: string;
}): Promise<void> {
  try {
    const phone = normalizeWhatsAppPhone(String(input.phone || ""));
    if (!phone || !String(input.agentUsername || "").trim()) return;
    const name = String(input.name || "").trim() || phone;

    await setOwner(phone, input.agentUsername, name);
    await upsertWhatsAppConversation({
      customer_phone: phone,
      last_message: `📋 Lead assigned: ${name}`,
      last_message_at: new Date().toISOString(),
    });
  } catch (error) {
    console.warn("[seedAssignedLeadIntoWhatsApp] failed:", error);
  }
}

/**
 * Remove a customer's phone from WhatsApp entirely: delete its conversation row
 * and its ownership. Used when a lead is deleted so it disappears from the
 * agent's WhatsApp inbox too (not just the call log). Best-effort.
 */
export async function purgeCustomerFromWhatsApp(phoneInput: string): Promise<void> {
  try {
    const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
    if (!phone) return;
    const supabase = admin();
    if (!supabase) return;
    await supabase.from("whatsapp_conversations").delete().eq("customer_phone", phone);
    await supabase.from("customer_owners").delete().eq("customer_phone", phone);
  } catch (error) {
    console.warn("[purgeCustomerFromWhatsApp] failed:", error);
  }
}

/**
 * Given a batch of phones, return only those OWNED (assigned) by this agent.
 * Used to scope the WhatsApp popup/notifications to the agent's own numbers.
 */
export async function filterPhonesOwnedByAgent(
  agentUsername: string | null | undefined,
  phones: string[],
): Promise<Set<string>> {
  const username = String(agentUsername || "").trim().toLowerCase();
  if (!username || !phones.length) return new Set();

  const supabase = admin();
  if (!supabase) return new Set();

  const normalized = Array.from(
    new Set(
      phones
        .map((p) => normalizeWhatsAppPhone(String(p || "")) || String(p || "").trim())
        .filter(Boolean),
    ),
  );
  if (!normalized.length) return new Set();

  const { data } = await supabase
    .from("customer_owners")
    .select("customer_phone")
    .eq("owner_username", username)
    .in("customer_phone", normalized);

  return new Set((data || []).map((row) => String((row as { customer_phone: string }).customer_phone)));
}
