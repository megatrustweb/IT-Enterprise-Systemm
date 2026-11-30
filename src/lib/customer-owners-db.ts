import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { upsertWhatsAppConversation } from "@/lib/whatsapp-messages-db";
import { selectInChunks } from "@/lib/supabase-chunk";
import { isSupportInstance, isSupportTeam, SUPPORT_TEAM, SUPPORT_DEFAULT_AGENT } from "@/lib/whatsapp-support";
import { realBrandForInstance } from "@/lib/whatsapp-number-tags";
import { evolutionLineAgents } from "@/lib/whatsapp-evolution-lines";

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
 *
 * `instance` (the number this send went out on) is required to cross the support
 * wall: Technical Support is its own department, so one of its agents replying on
 * some OTHER line (e.g. covering a sales number) must never silently make them
 * that customer's owner — that line's normal distribution/isolation stays in charge.
 * Pass it whenever the caller knows it; omitting it only skips this one guard.
 *
 * Best-effort (never throws): most call sites await this directly AFTER the
 * WhatsApp message has already been sent and saved, with no try/catch of their own
 * around the call (one, the Evolution webhook's support-line fallback, already
 * wraps it itself — `void autoCatchOwner(...).catch(() => null)`). Without this,
 * a transient lookup/DB hiccup here could surface to an agent as a false "failed"
 * error for a message that actually went through, while also leaving the customer
 * ownerless with no trace. Mirrors autoDistributeInbound's existing try/catch style.
 */
export async function autoCatchOwner(
  phoneInput: string,
  agentUsername: string | null | undefined,
  agentName?: string | null,
  instance?: string | null,
): Promise<{ caught: boolean; owner: string | null }> {
  try {
    const username = String(agentUsername || "").trim().toLowerCase();
    const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
    if (!username || !phone) return { caught: false, owner: null };

    // Only real registered agents catch (skip admin / "campaign" / unknown senders).
    const { data: agent } = await getAgentByUsername(username);
    if (!agent) return { caught: false, owner: null };

    if (isSupportTeam(agent.team) && !isSupportInstance(instance)) {
      return { caught: false, owner: null };
    }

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
  } catch (err) {
    console.error(`[autoCatchOwner] threw for ${phoneInput}:`, err instanceof Error ? err.message : err);
    return { caught: false, owner: null };
  }
}

/**
 * Auto-distribute a brand-new inbound conversation EQUALLY (round-robin) across the
 * sales Call Center (Birdie/Melsya) AND the Moderation team, EXCLUDING managers and
 * inactive agents. Only assigns if the number has no owner yet — never steals an
 * already-assigned customer. Best-effort (never throws); returns who got it.
 *
 * WHO is next. When the caller says which line the customer wrote on (`line`),
 * each line keeps its OWN turn: the eligible agent who was handed a new customer
 * from THIS line longest ago gets this one (someone who never had one from it goes
 * first; ties keep the username order). Read straight from the data, so adding or
 * removing an agent, pausing one, or a restart needs nothing to reset.
 *
 * Before this, every line shared ONE counter (all auto-distributed customers on
 * every line, modulo the list length). The busy Birdie Cloud number moved that
 * counter ~100 times a day, so on a quiet line such as melsya_2 the pick was
 * effectively random: one agent got 2 of its 4 new customers in a day and seven
 * got none. Callers that do not pass `line` (Snapchat lead forms) still use the
 * shared counter, exactly as before.
 */
export async function autoDistributeInbound(
  phoneInput: string,
  opts?: { brand?: string; salesBrands?: string[]; agentUsernames?: string[]; line?: string | null },
): Promise<{ assigned: boolean; owner: string | null }> {
  const line = String(opts?.line || "").trim();
  // One line's leads are handed out one at a time, so two customers arriving in the
  // same second cannot both read "X is next" — and the same customer's message burst
  // finds the owner the first message just set instead of being re-assigned.
  if (line) return inLineQueue(line.toLowerCase(), () => distributeInbound(phoneInput, opts, line));
  return distributeInbound(phoneInput, opts, null);
}

// ---------------------------------------------------------------------------------
// Per-line turn

/** Conversations read per page, newest first, when looking back over one line. */
const LINE_TURN_PAGE = 300;
/** At most this many pages (1,500 conversations) — a quiet line fits in one or two. */
const LINE_TURN_MAX_PAGES = 5;
/**
 * A customer counts as "handed out by this line" when their owner was set after
 * they first wrote here (5 s clock slack) and within 3 days of it — the webhook
 * sets it within a second; the unowned-conversation sweep can be later. A customer
 * who already had an owner from another line before writing here does not count.
 */
const LINE_TURN_EARLY_MS = 5 * 1000;
const LINE_TURN_LATE_MS = 3 * 24 * 60 * 60 * 1000;
/** Never let one stuck lookup hold a line's queue longer than this. */
const LINE_QUEUE_WAIT_MS = 15 * 1000;

const lineQueues = new Map<string, Promise<void>>();

/** Run `fn` after the previous lead on the same line has finished (or 15 s passed). */
async function inLineQueue<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const previous = lineQueues.get(key);
  let release: () => void = () => undefined;
  const mine = new Promise<void>((resolve) => {
    release = resolve;
  });
  lineQueues.set(key, mine);
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    if (previous) {
      await Promise.race([
        previous,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, LINE_QUEUE_WAIT_MS);
        }),
      ]);
    }
    return await fn();
  } finally {
    if (timer) clearTimeout(timer);
    release();
    if (lineQueues.get(key) === mine) lineQueues.delete(key);
  }
}

/**
 * When each of `usernames` was last handed a new customer from `line` (epoch ms).
 * Absent = not within the look-back. null = a query failed (the caller falls back).
 */
async function lastLeadOnLine(
  supabase: SupabaseClient,
  line: string,
  usernames: string[],
): Promise<Map<string, number> | null> {
  const wanted = Array.from(new Set(usernames.filter(Boolean)));
  const wantedLower = new Set(wanted.map((u) => u.toLowerCase()));
  const last = new Map<string, number>();
  if (!wanted.length) return last;

  for (let page = 0; page < LINE_TURN_MAX_PAGES; page += 1) {
    const from = page * LINE_TURN_PAGE;
    const { data: convs, error } = await supabase
      .from("whatsapp_conversations")
      .select("customer_phone, created_at")
      .eq("instance", line)
      .not("is_group", "is", true)
      .order("created_at", { ascending: false })
      .range(from, from + LINE_TURN_PAGE - 1);
    if (error) {
      console.warn(`[autoDistributeInbound] line look-back failed on ${line}: ${error.message}`);
      return null;
    }
    const rows = (convs || []) as { customer_phone: string | null; created_at: string | null }[];

    const startedAt = new Map<string, number>();
    for (const r of rows) {
      const p = String(r.customer_phone || "");
      const t = Date.parse(String(r.created_at || ""));
      if (p && Number.isFinite(t) && !startedAt.has(p)) startedAt.set(p, t);
    }
    if (startedAt.size) {
      type OwnerRow = { customer_phone: string; owner_username: string | null; first_contact_at: string | null };
      const { data: owners, error: ownErr } = await selectInChunks<OwnerRow>(Array.from(startedAt.keys()), (chunk) =>
        supabase
          .from("customer_owners")
          .select("customer_phone, owner_username, first_contact_at")
          .eq("assigned_by", "auto-distribute")
          .in("owner_username", wanted)
          .in("customer_phone", chunk),
      );
      if (ownErr) {
        console.warn(`[autoDistributeInbound] owner look-back failed on ${line}: ${ownErr.message}`);
        return null;
      }
      for (const o of owners) {
        const who = String(o.owner_username || "").toLowerCase();
        const began = startedAt.get(String(o.customer_phone));
        const at = Date.parse(String(o.first_contact_at || ""));
        if (!wantedLower.has(who) || began === undefined || !Number.isFinite(at)) continue;
        if (at < began - LINE_TURN_EARLY_MS || at > began + LINE_TURN_LATE_MS) continue;
        if (at > (last.get(who) ?? -Infinity)) last.set(who, at);
      }
    }

    if (rows.length < LINE_TURN_PAGE) break; // the line's whole history is read
    if (Array.from(wantedLower).every((u) => last.has(u))) break; // everyone placed
  }
  return last;
}

/**
 * The agent whose last customer from this line is the oldest; never-had-one first.
 * `eligible` arrives username-sorted, and a strict `<` keeps that order on ties.
 */
export function pickLeastRecent<T extends { username: string }>(eligible: T[], last: Map<string, number>): T | null {
  let best: T | null = null;
  let bestAt = Infinity;
  for (const a of eligible) {
    const at = last.get(String(a.username).toLowerCase()) ?? -Infinity;
    if (best === null || at < bestAt) {
      best = a;
      bestAt = at;
    }
  }
  return best;
}

async function distributeInbound(
  phoneInput: string,
  opts: { brand?: string; salesBrands?: string[]; agentUsernames?: string[] } | undefined,
  line: string | null,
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

    if (!eligible.length) {
      // Silent until now: a lead with nobody eligible to take it used to vanish
      // with no trace, and attributeCampaignReply's OWN separate round-robin
      // (a different counter) would then grab it instead — two uncoordinated
      // rotations competing for the same unowned lead, which is why a customer
      // sometimes lands on an agent nobody expected.
      console.warn(`[autoDistributeInbound] no eligible agent for ${phone} (brand=${leadBrand || "none"})`);
      return { assigned: false, owner: null };
    }

    type Agent = { username: string; display_name?: string; brand?: string };
    let agent: Agent | null = null;
    if (line) {
      // This line's own turn (see autoDistributeInbound). A failed look-back falls
      // through to the shared counter below rather than leaving the customer unowned.
      const last = await lastLeadOnLine(
        supabase,
        line,
        eligible.map((a) => String((a as Agent).username)),
      ).catch(() => null);
      if (last) agent = pickLeastRecent(eligible as Agent[], last);
    }
    if (!agent) {
      // Shared round-robin position = how many we've auto-distributed so far.
      const { count } = await supabase
        .from("customer_owners")
        .select("*", { count: "exact", head: true })
        .eq("assigned_by", "auto-distribute");
      const idx = (count ?? 0) % eligible.length;
      agent = eligible[idx] as Agent;
    }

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
    if (error) {
      console.error(`[autoDistributeInbound] upsert failed for ${phone} -> ${agent.username}:`, error.message);
      return { assigned: false, owner: null };
    }
    return { assigned: true, owner: agent.username };
  } catch (err) {
    console.error(
      `[autoDistributeInbound] threw for ${phoneInput}:`,
      err instanceof Error ? err.message : err,
    );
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

/**
 * Reconciliation sweep for autoDistributeInbound's "no eligible agent" branch above:
 * a brand-new inbound conversation that arrived at the exact moment no agent was
 * active for its brand is left ownerless ON PURPOSE (never mis-assigned) — but until
 * now nothing ever came back to retry it once an agent is active again. This finds
 * real conversations that still have no row in customer_owners at all and gives
 * autoDistributeInbound another chance at them, using its existing rotation exactly
 * as the webhooks already do.
 *
 * Reads from whatsapp_unowned_conversations (a DB view doing the actual LEFT JOIN /
 * owner_username IS NULL anti-join) rather than pulling the N most-recently-active
 * conversations system-wide and checking which of those happen to be unowned: at
 * this app's traffic volume the top-N most recent conversations are nearly always
 * already owned, so a genuinely unowned one — by definition less likely to have
 * fresh activity — would rarely even land inside that window (measured: a first
 * version built this way checked 0 of the 14 real unowned conversations that
 * existed at that moment). The view already excludes instance = 'birdie_respond'
 * (the respond.io backlog — thousands of already-known unassigned leads a
 * separate, existing daily-drip cron drains deliberately slowly, 10 per active
 * agent per day; sweeping it in here would dump that whole backlog onto the
 * rotation at once instead of leaving it to that cron), is_group, and
 * status = 'archived'.
 *
 * Best-effort and bounded to a page (opts?.limit ?? 200) rather than the whole
 * view, so one run stays cheap enough to repeat on a schedule.
 */
export async function sweepUnownedConversations(
  opts?: { limit?: number },
): Promise<{ checked: number; assigned: number; skipped: number }> {
  const supabase = admin();
  if (!supabase) return { checked: 0, assigned: 0, skipped: 0 };

  const limit = opts?.limit ?? 200;

  type Candidate = { customer_phone: string | null; instance: string | null; last_message_at: string | null };
  const { data: candidates, error: candErr } = await supabase
    .from("whatsapp_unowned_conversations")
    .select("customer_phone, instance, last_message_at")
    .order("last_message_at", { ascending: false })
    .limit(limit);

  if (candErr) {
    console.error(`[sweepUnownedConversations] candidate query failed:`, candErr.message);
    return { checked: 0, assigned: 0, skipped: 0 };
  }

  const rows = (candidates || []) as Candidate[];

  let checked = 0;
  let assigned = 0;
  let skipped = 0;
  const seen = new Set<string>();

  for (const row of rows) {
    const phone = normalizeWhatsAppPhone(String(row.customer_phone || ""));
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    checked += 1;

    const instance = row.instance ?? null;
    if (isSupportInstance(instance)) {
      // Technical Support has its own default-agent catch path; this sweep is not it.
      skipped += 1;
      continue;
    }

    const instanceBrand = realBrandForInstance(instance);
    const brand: "birdie" | "melsya" | null =
      instanceBrand === "birdie" || instanceBrand === "melsya" ? instanceBrand : null;
    if (!brand) {
      // Not a brand/queue autoDistributeInbound's rotation was built for (e.g. sanad,
      // uae, or an unrecognized instance) — leave it alone rather than guessing.
      skipped += 1;
      continue;
    }

    const result = await autoDistributeInbound(phone, {
      brand,
      agentUsernames: evolutionLineAgents(instance) || undefined,
      line: instance,
    });
    if (result.assigned) {
      assigned += 1;
    } else {
      skipped += 1;
    }
  }

  console.log(`[sweepUnownedConversations] checked=${checked} assigned=${assigned} skipped=${skipped}`);
  return { checked, assigned, skipped };
}

/**
 * Round-robin the Technical Support queue across every active support-team agent,
 * instead of dumping everything on one hardcoded default. Used both for a fresh
 * inbound message that has no owner yet and for a sales/moderation handoff.
 *
 * LEAST-LOADED rather than a count-mod rotation: autoCatchOwner and setOwner
 * (the two functions both feeds end up calling) tag assigned_by with the AGENT's
 * own username, not a shared marker — so there is no single counter to rotate
 * against without changing those two shared, heavily-used functions. Picking
 * whoever currently owns fewer of the support queue's customers self-balances
 * instead: correct however many came from each feed, and self-healing if a case
 * is ever reassigned by hand. Falls back to SUPPORT_DEFAULT_AGENT only if the
 * support team is somehow empty, so this never returns nothing.
 */
export async function nextSupportAgent(): Promise<{ username: string; name: string | null }> {
  const supabase = admin();
  if (!supabase) return { username: SUPPORT_DEFAULT_AGENT, name: null };

  const { data: agents } = await supabase
    .from("call_center_agents")
    .select("username, display_name, role, status")
    .eq("team", SUPPORT_TEAM);

  const eligible = (agents || [])
    .filter((a) => {
      const role = String((a as { role?: string }).role || "").toLowerCase();
      const status = String((a as { status?: string }).status || "active").toLowerCase();
      // Managers and any paused/inactive agent are out of the rotation, exactly
      // like the sales round-robin — a paused agent should not keep getting fed
      // new support cases.
      if (role === "manager" || status === "inactive" || status === "paused") return false;
      return true;
    })
    .map((a) => ({
      username: String((a as { username: string }).username).toLowerCase(),
      name: (a as { display_name?: string }).display_name || null,
    }))
    .sort((a, b) => a.username.localeCompare(b.username));

  if (!eligible.length) return { username: SUPPORT_DEFAULT_AGENT, name: null };
  if (eligible.length === 1) return eligible[0];

  const usernames = eligible.map((a) => a.username);
  const { data: owned } = await supabase.from("customer_owners").select("owner_username").in("owner_username", usernames);
  const loadByUser = new Map<string, number>(usernames.map((u) => [u, 0]));
  for (const row of owned || []) {
    const u = String((row as { owner_username?: string }).owner_username || "").toLowerCase();
    if (loadByUser.has(u)) loadByUser.set(u, (loadByUser.get(u) || 0) + 1);
  }

  let pick = eligible[0];
  let pickLoad = loadByUser.get(pick.username) ?? 0;
  for (const a of eligible.slice(1)) {
    const load = loadByUser.get(a.username) ?? 0;
    if (load < pickLoad) {
      pick = a;
      pickLoad = load;
    }
  }
  return pick;
}
