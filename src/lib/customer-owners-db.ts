import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { upsertWhatsAppConversation } from "@/lib/whatsapp-messages-db";
import { selectInChunks } from "@/lib/supabase-chunk";

/**
 * Test / demo accounts that must NEVER receive live leads (they can still log in for
 * testing, but they're kept out of both auto-distribution and manual redistribution).
 */
const DISTRIBUTION_EXCLUDED = new Set(["m_7001", "m_7002", "m_7003"]);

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
 * Auto-distribute a brand-new inbound conversation EQUALLY (round-robin) across the
 * sales Call Center (Birdie/Melsya) AND the Moderation team, EXCLUDING managers and
 * inactive agents. Only assigns if the number has no owner yet — never steals an
 * already-assigned customer. Best-effort (never throws); returns who got it.
 *
 * Rotation is keyed off how many customers were previously auto-distributed, so each
 * new conversation goes to the next agent in a stable (username-sorted) order.
 */
export async function autoDistributeInbound(
  phoneInput: string,
  opts?: { brand?: string; salesBrands?: string[]; agentUsernames?: string[] },
): Promise<{ assigned: boolean; owner: string | null }> {
  try {
    const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
    if (!phone) return { assigned: false, owner: null };

    const supabase = admin();
    if (!supabase) return { assigned: false, owner: null };

    // Never steal an already-owned customer.
    const { data: existing } = await supabase
      .from("customer_owners")
      .select("owner_username")
      .eq("customer_phone", phone)
      .maybeSingle();
    const currentOwner = (existing as { owner_username?: string } | null)?.owner_username;
    if (currentOwner) return { assigned: false, owner: currentOwner };

    // BRAND-SCOPED distribution: a lead that arrived on the BIRDIE number goes only to
    // Birdie agents, and a MELYSA-number lead only to Melysa agents (across BOTH the
    // sales Call Center and Moderation). So a Melysa moderator never gets a Birdie lead.
    const leadBrand = String(opts?.brand || "").toLowerCase();
    const explicitList = (opts?.agentUsernames || []).map((u) => String(u).toLowerCase()).filter(Boolean);
    const explicitSet = new Set(explicitList);
    const salesBrands = (opts?.salesBrands?.length ? opts.salesBrands : ["birdie", "melsya"]).map((b) =>
      b.toLowerCase(),
    );

    const { data: agents } = await supabase
      .from("call_center_agents")
      .select("username, display_name, team, brand, role, status")
      .in("team", ["moderation", "call_center"]);

    const eligible = (agents || [])
      .filter((a) => {
        const role = String((a as { role?: string }).role || "").toLowerCase();
        const status = String((a as { status?: string }).status || "active").toLowerCase();
        // Managers and any suspended/inactive agent are out of the new-lead rotation,
        // so pausing an agent (admin User Management) stops them receiving new leads.
        if (role === "manager" || status === "inactive" || status === "paused") return false;
        const aBrand = String((a as { brand?: string }).brand || "").toLowerCase();
        const uname = String((a as { username: string }).username || "").toLowerCase();
        // Test/demo accounts never receive live leads.
        if (DISTRIBUTION_EXCLUDED.has(uname)) return false;
        // 1) An explicit per-number list wins: only those hand-picked agents (any brand).
        if (explicitSet.size) return explicitSet.has(uname);
        // 2) When we know the lead's brand, match the agent's brand exactly (both teams).
        if (leadBrand) return aBrand === leadBrand;
        // 3) Legacy fallback (no brand given): sales Birdie/Melsya agents + all moderation.
        if ((a as { team?: string }).team === "call_center") return salesBrands.includes(aBrand);
        return (a as { team?: string }).team === "moderation";
      })
      .sort((a, b) =>
        String((a as { username: string }).username).localeCompare(String((b as { username: string }).username)),
      );

    if (!eligible.length) return { assigned: false, owner: null };

    // Round-robin position = how many we've auto-distributed so far.
    const { count } = await supabase
      .from("customer_owners")
      .select("*", { count: "exact", head: true })
      .eq("assigned_by", "auto-distribute");
    const idx = (count ?? 0) % eligible.length;
    const agent = eligible[idx] as { username: string; display_name?: string; brand?: string };

    const nowIso = new Date().toISOString();
    const { error } = await supabase.from("customer_owners").upsert(
      {
        customer_phone: phone,
        owner_username: agent.username,
        owner_name: agent.display_name || agent.username,
        line_brand: agent.brand ?? null,
        assigned_by: "auto-distribute",
        first_contact_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "customer_phone" },
    );
    if (error) return { assigned: false, owner: null };
    return { assigned: true, owner: agent.username };
  } catch {
    return { assigned: false, owner: null };
  }
}

/**
 * Capture the customer's real NAME that Meta sends with the first message (the WhatsApp
 * profile name) so leads surface by name — for the agent, Toqa, and managers — instead
 * of a bare number. Only fills a blank name (never overwrites an agent-entered one), and
 * stamps first_inbound_at once (used by the campaign response-time report). Best-effort.
 */
export async function captureLeadName(phoneInput: string, name?: string | null): Promise<void> {
  try {
    const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
    const supabase = admin();
    if (!phone || !supabase) return;
    const clean = String(name || "").trim();
    const nowIso = new Date().toISOString();
    // Stamp the first-inbound time exactly once (for response-time metrics).
    await supabase.from("customer_owners").update({ first_inbound_at: nowIso }).eq("customer_phone", phone).is("first_inbound_at", null);
    if (clean) {
      await supabase.from("customer_owners").update({ customer_name: clean }).eq("customer_phone", phone).is("customer_name", null);
      await supabase.from("whatsapp_conversations").update({ customer_name: clean }).eq("customer_phone", phone).is("customer_name", null);
    }
  } catch {
    /* best-effort */
  }
}

/**
 * Mark a customer as a closed SALE (agent recorded a sale over WhatsApp). Powers the
 * hot/sale/cold breakdown in the campaign dashboard. Idempotent; best-effort.
 */
export async function markCustomerSale(phoneInput: string): Promise<void> {
  try {
    const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
    const supabase = admin();
    if (!phone) return;
    await supabase
      .from("customer_owners")
      .update({ has_sale: true, sale_at: new Date().toISOString() })
      .eq("customer_phone", phone);
  } catch {
    /* best-effort */
  }
}

/**
 * FIRST-TOUCH attribution: record which social platform (facebook/instagram/…) a
 * customer arrived from, plus the raw ad referral (headline, source url, thumbnail).
 * Only sets it if not already set, so a returning customer keeps their first source.
 * Best-effort (never throws). The customer_owners row is expected to exist already
 * (auto-distribution creates it just before this runs).
 */
export async function setSourcePlatform(
  phoneInput: string,
  platform: string | null,
  referral?: unknown,
): Promise<void> {
  try {
    const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
    const supabase = admin();
    if (!phone || !supabase || !platform) return;
    await supabase
      .from("customer_owners")
      .update({
        source_platform: platform,
        source_referral: referral ?? null,
        source_platform_at: new Date().toISOString(),
      })
      .eq("customer_phone", phone)
      .is("source_platform", null);
  } catch {
    /* best-effort */
  }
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
 * Redistribute EVERY lead owned by one agent EQUALLY (round-robin) across the rest of
 * the eligible sales/moderation team — used when an agent resigns. Keeps brand
 * consistency (a Birdie agent's leads go only to other Birdie agents). Excludes
 * managers, suspended/inactive agents, and the leaving agent. The full chat history
 * follows automatically (messages are keyed by customer_phone, not by owner).
 */
export async function redistributeAgentLeads(
  fromUsername: string,
): Promise<{ ok: boolean; moved: number; distribution: Record<string, number>; pool: string[]; error?: string }> {
  const from = String(fromUsername || "").trim().toLowerCase();
  if (!from) return { ok: false, moved: 0, distribution: {}, pool: [], error: "from is required" };
  const supabase = admin();
  if (!supabase) return { ok: false, moved: 0, distribution: {}, pool: [], error: "Supabase not configured" };

  const { data: fromAgent } = await supabase
    .from("call_center_agents")
    .select("brand")
    .eq("username", from)
    .maybeSingle();
  const fromBrand = String((fromAgent as { brand?: string } | null)?.brand || "").toLowerCase();

  const { data: agents } = await supabase
    .from("call_center_agents")
    .select("username, display_name, brand, team, role, status")
    .in("team", ["moderation", "call_center"]);

  const pool = (agents || [])
    .filter((a) => {
      const role = String((a as { role?: string }).role || "").toLowerCase();
      const status = String((a as { status?: string }).status || "active").toLowerCase();
      if (role === "manager" || status === "paused" || status === "inactive") return false;
      const uname = String((a as { username: string }).username).toLowerCase();
      if (uname === from || DISTRIBUTION_EXCLUDED.has(uname)) return false;
      const b = String((a as { brand?: string }).brand || "").toLowerCase();
      return fromBrand ? b === fromBrand : true; // keep brand consistency
    })
    .sort((a, b) =>
      String((a as { username: string }).username).localeCompare(String((b as { username: string }).username)),
    ) as Array<{ username: string; display_name?: string; brand?: string }>;

  if (!pool.length) return { ok: false, moved: 0, distribution: {}, pool: [], error: "no eligible agents to receive the leads" };

  const { data: owned } = await supabase
    .from("customer_owners")
    .select("customer_phone")
    .eq("owner_username", from)
    .order("customer_phone", { ascending: true });
  const phones = (owned || []).map((r) => String((r as { customer_phone: string }).customer_phone));

  const nowIso = new Date().toISOString();
  const distribution: Record<string, number> = {};
  let moved = 0;
  for (let i = 0; i < phones.length; i++) {
    const t = pool[i % pool.length];
    const { error } = await supabase
      .from("customer_owners")
      .update({
        owner_username: t.username,
        owner_name: t.display_name || t.username,
        line_brand: t.brand ?? null,
        assigned_by: "manager-redistribute",
        updated_at: nowIso,
      })
      .eq("customer_phone", phones[i]);
    if (!error) {
      moved++;
      distribution[t.username] = (distribution[t.username] || 0) + 1;
    }
  }
  return { ok: true, moved, distribution, pool: pool.map((p) => p.username) };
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
      direction: "inbound",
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

  // Batched: the caller passes a whole page of numbers, and an unbatched `.in()`
  // is refused past roughly 220 of them — which would read as "owns none of these".
  const { data } = await selectInChunks<{ customer_phone: string }>(normalized, (chunk) =>
    supabase.from("customer_owners").select("customer_phone").eq("owner_username", username).in("customer_phone", chunk),
  );

  return new Set(data.map((row) => String(row.customer_phone)));
}
