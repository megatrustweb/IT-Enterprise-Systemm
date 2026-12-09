import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { SUPPORT_TEAM, SUPPORT_INSTANCE } from "@/lib/whatsapp-support";
import { selectInChunks } from "@/lib/supabase-chunk";
import type { SessionPayload } from "@/lib/session";

/**
 * Technical Support cases (project MC-SUP-01).
 *
 * A CASE is one episode of a customer's problem: it opens with their first message
 * on the support line (or a call-center handoff), lives in one of the lifecycle tabs,
 * and ends only with "Solved". Everything that happens to it is an EVENT, which is
 * what the transfer report, the manager's numbers and the customer history read.
 *
 *   in_progress  default for every new or transferred case
 *   no_answer    the agent wrote last and the customer never answered — set by the
 *                5 PM rule; back to in_progress by hand, or by the customer writing
 *   maintenance  needs a repair — only with a ticket number (recorded for the manager to review)
 *   escalated    the manager's queue; he closes it or hands it back to the same agent
 *   solved       closed. A call-center case goes back to the very agent who sent it.
 */

export type CaseStatus = "in_progress" | "no_answer" | "maintenance" | "escalated" | "solved";
export const OPEN_STATUSES: CaseStatus[] = ["in_progress", "no_answer", "maintenance", "escalated"];

export type SupportCase = {
  id: number;
  customer_phone: string;
  customer_name: string | null;
  instance: string | null;
  status: CaseStatus;
  owner_username: string | null;
  owner_name: string | null;
  source: "direct" | "call_center" | "renewal" | "manual";
  sent_by_username: string | null;
  sent_by_name: string | null;
  odoo_ticket: string | null;
  escalated_by: string | null;
  escalated_by_name: string | null;
  escalation_reason: string | null;
  renewal_id: number | null;
  opened_at: string;
  first_response_at: string | null;
  status_changed_at: string;
  closed_at: string | null;
  closed_by: string | null;
};

export type SupportAgent = {
  username: string;
  name: string;
  role: string;
  status: string;
  on_break: boolean;
  break_since: string | null;
  last_seen_at: string | null;
  online: boolean;
};

export type Actor = { username: string; name: string | null; manager: boolean; admin: boolean };

/** An agent counts as online when the support page/app pinged within this window. */
export const ONLINE_MS = 3 * 60 * 1000;
const TZ = "Africa/Cairo";

let client: SupabaseClient | null = null;
export function supportDb(): SupabaseClient | null {
  if (client) return client;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}
function db(): SupabaseClient {
  const c = supportDb();
  if (!c) throw new Error("database not configured");
  return c;
}

// ------------------------------------------------------------------ who is calling

/** The support manager (or the system admin). Agents get false. */
export function isSupportManager(s: SessionPayload | null): boolean {
  if (!s) return false;
  const r = String(s.r || "").toLowerCase();
  const ar = String(s.ar || "").toLowerCase();
  if (r === "admin") return true;
  return String(s.t || "").toLowerCase() === SUPPORT_TEAM && (r === "manager" || ar === "manager" || ar === "supervisor");
}
export function actorFrom(s: SessionPayload): Actor {
  return { username: String(s.u).toLowerCase(), name: s.n || null, manager: isSupportManager(s), admin: String(s.r || "").toLowerCase() === "admin" };
}

// ------------------------------------------------------------------ settings + roster

export type SupportSettings = { distribution_mode: "round_robin" | "least_load"; no_answer_hour: number; no_answer_last_run: string | null };
export async function getSettings(): Promise<SupportSettings> {
  const { data } = await db().from("support_settings").select("distribution_mode, no_answer_hour, no_answer_last_run").eq("id", 1).maybeSingle();
  return {
    distribution_mode: (data?.distribution_mode as SupportSettings["distribution_mode"]) || "round_robin",
    no_answer_hour: Number(data?.no_answer_hour ?? 17),
    no_answer_last_run: (data?.no_answer_last_run as string) || null,
  };
}
export async function updateSettings(patch: Partial<Pick<SupportSettings, "distribution_mode" | "no_answer_hour">>, actor: Actor) {
  const row: Record<string, unknown> = { id: 1, updated_by: actor.username, updated_at: new Date().toISOString() };
  if (patch.distribution_mode === "round_robin" || patch.distribution_mode === "least_load") row.distribution_mode = patch.distribution_mode;
  if (Number.isInteger(patch.no_answer_hour) && patch.no_answer_hour! >= 0 && patch.no_answer_hour! <= 23) row.no_answer_hour = patch.no_answer_hour;
  const { error } = await db().from("support_settings").upsert(row, { onConflict: "id" });
  if (error) throw new Error(error.message);
  return getSettings();
}

/** Everyone on the support team, with break + online state. Managers included (role tells). */
export async function supportRoster(): Promise<SupportAgent[]> {
  const [{ data: agents }, { data: states }] = await Promise.all([
    db().from("call_center_agents").select("username, display_name, role, status").eq("team", SUPPORT_TEAM),
    db().from("support_agent_state").select("username, on_break, break_since, last_seen_at"),
  ]);
  const st = new Map((states || []).map((s) => [String(s.username).toLowerCase(), s]));
  const now = Date.now();
  return (agents || [])
    .map((a) => {
      const u = String(a.username).toLowerCase();
      const s = st.get(u);
      const seen = s?.last_seen_at ? Date.parse(String(s.last_seen_at)) : 0;
      return {
        username: u,
        name: String(a.display_name || a.username),
        role: String(a.role || "agent").toLowerCase(),
        status: String(a.status || "active").toLowerCase(),
        on_break: Boolean(s?.on_break),
        break_since: (s?.break_since as string) || null,
        last_seen_at: (s?.last_seen_at as string) || null,
        online: seen > 0 && now - seen < ONLINE_MS,
      };
    })
    .sort((a, b) => a.username.localeCompare(b.username));
}

/** Agents who can be handed work: active, not managers. */
function workers(roster: SupportAgent[]) {
  return roster.filter((a) => a.role !== "manager" && a.status !== "paused" && a.status !== "inactive");
}

/**
 * Who gets the next case. Online and not on break first; if nobody is online, anyone
 * not on break (a customer should not wait for someone to open the page); if the whole
 * team is on break, nobody — the case waits as "unassigned" and is handed out the moment
 * someone comes back (endBreak / the tick cron).
 *   round_robin: whoever was handed a NEW case longest ago
 *   least_load:  whoever holds the fewest open cases right now
 */
export async function pickSupportAgent(opts?: { exclude?: string[] }): Promise<SupportAgent | null> {
  const exclude = new Set((opts?.exclude || []).map((u) => u.toLowerCase()));
  const roster = await supportRoster();
  const free = workers(roster).filter((a) => !a.on_break && !exclude.has(a.username));
  const online = free.filter((a) => a.online);
  const pool = online.length ? online : free;
  if (!pool.length) return null;
  if (pool.length === 1) return pool[0];
  const settings = await getSettings();
  const names = pool.map((a) => a.username);

  if (settings.distribution_mode === "least_load") {
    const { data } = await db().from("support_cases").select("owner_username").is("closed_at", null).in("owner_username", names);
    const load = new Map(names.map((n) => [n, 0]));
    for (const r of data || []) {
      const u = String(r.owner_username || "").toLowerCase();
      if (load.has(u)) load.set(u, (load.get(u) || 0) + 1);
    }
    return pool.reduce((best, a) => ((load.get(a.username) || 0) < (load.get(best.username) || 0) ? a : best), pool[0]);
  }

  const { data } = await db()
    .from("support_case_events")
    .select("to_agent, at")
    .in("kind", ["opened", "assigned", "auto_assigned"])
    .in("to_agent", names)
    .order("at", { ascending: false })
    .limit(400);
  const last = new Map<string, number>();
  for (const r of data || []) {
    const u = String(r.to_agent || "").toLowerCase();
    if (!last.has(u)) last.set(u, Date.parse(String(r.at)));
  }
  return pool.reduce((best, a) => ((last.get(a.username) ?? -Infinity) < (last.get(best.username) ?? -Infinity) ? a : best), pool[0]);
}

// ------------------------------------------------------------------ reading cases

const CASE_COLS =
  "id, customer_phone, customer_name, instance, status, owner_username, owner_name, source, sent_by_username, sent_by_name, odoo_ticket, escalated_by, escalated_by_name, escalation_reason, renewal_id, opened_at, first_response_at, status_changed_at, closed_at, closed_by";

export async function openCaseFor(phoneInput: string): Promise<SupportCase | null> {
  const phone = normalizeWhatsAppPhone(phoneInput);
  if (!phone) return null;
  const { data } = await db().from("support_cases").select(CASE_COLS).eq("customer_phone", phone).is("closed_at", null).maybeSingle();
  return (data as SupportCase) || null;
}

/** Open cases plus the ones solved in the last `solvedDays` days — what the inbox tabs show. */
export async function listCases(solvedDays = 2): Promise<SupportCase[]> {
  const since = new Date(Date.now() - solvedDays * 86400000).toISOString();
  const [{ data: open }, { data: solved }] = await Promise.all([
    db().from("support_cases").select(CASE_COLS).is("closed_at", null).limit(2000),
    db().from("support_cases").select(CASE_COLS).not("closed_at", "is", null).gte("closed_at", since).order("closed_at", { ascending: false }).limit(1000),
  ]);
  // A phone with an open case shows that case, never an older solved one.
  const openPhones = new Set((open || []).map((c) => c.customer_phone));
  const seen = new Set<string>();
  const solvedLatest = ((solved || []) as SupportCase[]).filter((c) => {
    if (openPhones.has(c.customer_phone) || seen.has(c.customer_phone)) return false;
    seen.add(c.customer_phone);
    return true;
  });
  return [...((open || []) as SupportCase[]), ...solvedLatest];
}

// ------------------------------------------------------------------ writing

type EventRow = {
  case_id?: number | null;
  renewal_id?: number | null;
  customer_phone: string;
  kind: string;
  actor_username?: string | null;
  actor_name?: string | null;
  from_status?: string | null;
  to_status?: string | null;
  from_agent?: string | null;
  from_agent_name?: string | null;
  to_agent?: string | null;
  to_agent_name?: string | null;
  reason?: string | null;
  ref?: string | null;
  meta?: Record<string, unknown> | null;
};
export async function logEvent(e: EventRow) {
  const { error } = await db().from("support_case_events").insert({ ...e, at: new Date().toISOString() });
  if (error) console.warn("[support] event not logged:", error.message);
}

async function patchCase(id: number, patch: Partial<SupportCase> & Record<string, unknown>) {
  const { data, error } = await db()
    .from("support_cases")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(CASE_COLS)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as SupportCase;
}

/** Mirror the case owner onto customer_owners — only where support already owns the
 *  customer (or nobody does). A sales customer who writes to support stays sales'. */
async function mirrorOwner(phone: string, agent: { username: string; name: string } | null, assignedBy: string) {
  if (!agent) return;
  const { data: cur } = await db().from("customer_owners").select("owner_username").eq("customer_phone", phone).maybeSingle();
  const curOwner = String(cur?.owner_username || "").toLowerCase();
  if (curOwner) {
    const { data: a } = await db().from("call_center_agents").select("team").eq("username", curOwner).maybeSingle();
    if (String(a?.team || "") !== SUPPORT_TEAM) return;
    await db().from("customer_owners").update({ owner_username: agent.username, owner_name: agent.name, assigned_by: assignedBy, updated_at: new Date().toISOString() }).eq("customer_phone", phone);
    return;
  }
  await db().from("customer_owners").upsert(
    { customer_phone: phone, owner_username: agent.username, owner_name: agent.name, line_brand: "birdie", assigned_by: assignedBy, first_contact_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { onConflict: "customer_phone" },
  );
}

/**
 * A customer wrote on the support line. Returns their open case, creating one when
 * there is none (first contact, or writing again after Solved). A reply while in
 * No Answer brings the case back to In Progress: the customer is waiting again.
 */
export async function ensureCaseForInbound(phoneInput: string, name: string | null, instance = SUPPORT_INSTANCE): Promise<SupportCase | null> {
  const phone = normalizeWhatsAppPhone(phoneInput);
  if (!phone) return null;
  const open = await openCaseFor(phone);
  if (open) {
    if (open.status === "no_answer") {
      const c = await patchCase(open.id, { status: "in_progress", status_changed_at: new Date().toISOString() });
      await logEvent({ case_id: open.id, customer_phone: phone, kind: "customer_replied", from_status: "no_answer", to_status: "in_progress", actor_username: "customer", actor_name: name });
      return c;
    }
    if (!open.owner_username) return (await assignCase(open, null)) || open;
    return open;
  }

  // Returning customer → their own support agent if they are free; else the next one.
  let agent: { username: string; name: string } | null = null;
  const { data: own } = await db().from("customer_owners").select("owner_username").eq("customer_phone", phone).maybeSingle();
  const roster = await supportRoster();
  const mine = workers(roster).find((a) => a.username === String(own?.owner_username || "").toLowerCase() && !a.on_break);
  agent = mine || (await pickSupportAgent());

  const nowIso = new Date().toISOString();
  const { data, error } = await db()
    .from("support_cases")
    .insert({ customer_phone: phone, customer_name: name, instance, status: "in_progress", owner_username: agent?.username ?? null, owner_name: agent?.name ?? null, source: "direct", opened_at: nowIso, status_changed_at: nowIso })
    .select(CASE_COLS)
    .maybeSingle();
  if (error) {
    // Two messages of the same burst raced; the other one opened it.
    if (String(error.code) === "23505") return openCaseFor(phone);
    throw new Error(error.message);
  }
  const c = data as SupportCase;
  await logEvent({ case_id: c.id, customer_phone: phone, kind: "opened", to_status: "in_progress", to_agent: agent?.username ?? null, to_agent_name: agent?.name ?? null, actor_username: "system", actor_name: mine ? "رجع لنفس الموظف" : "التوزيع الآلي" });
  if (agent) await mirrorOwner(phone, agent, "support-distribute");
  return c;
}

/** Hand an unowned case to the next free agent ("auto_assigned" — never shown as a transfer). */
async function assignCase(c: SupportCase, exclude: string[] | null): Promise<SupportCase | null> {
  const agent = await pickSupportAgent({ exclude: exclude || [] });
  if (!agent) return null;
  const updated = await patchCase(c.id, { owner_username: agent.username, owner_name: agent.name });
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "auto_assigned", to_agent: agent.username, to_agent_name: agent.name, actor_username: "system", actor_name: "التوزيع الآلي", reason: "كانت مستنية موظف متاح" });
  await mirrorOwner(c.customer_phone, agent, "support-distribute");
  return updated;
}

/** Call-center handoff: the case remembers who sent it, so Solved can hand it straight back. */
export async function openCaseFromHandoff(opts: { phone: string; name: string | null; sentBy: { username: string; name: string | null } | null; agent: { username: string; name: string | null } }) {
  const phone = normalizeWhatsAppPhone(opts.phone);
  if (!phone) return null;
  const existing = await openCaseFor(phone);
  const nowIso = new Date().toISOString();
  if (existing) {
    const c = await patchCase(existing.id, { source: "call_center", sent_by_username: opts.sentBy?.username ?? existing.sent_by_username, sent_by_name: opts.sentBy?.name ?? existing.sent_by_name });
    await logEvent({ case_id: c.id, customer_phone: phone, kind: "assigned", actor_username: opts.sentBy?.username, actor_name: opts.sentBy?.name, from_agent: opts.sentBy?.username, from_agent_name: opts.sentBy?.name, to_agent: c.owner_username, to_agent_name: c.owner_name, reason: "تحويل من الكول سنتر للدعم الفني" });
    return c;
  }
  const { data, error } = await db()
    .from("support_cases")
    .insert({ customer_phone: phone, customer_name: opts.name, instance: SUPPORT_INSTANCE, status: "in_progress", owner_username: opts.agent.username, owner_name: opts.agent.name, source: "call_center", sent_by_username: opts.sentBy?.username ?? null, sent_by_name: opts.sentBy?.name ?? null, opened_at: nowIso, status_changed_at: nowIso })
    .select(CASE_COLS)
    .maybeSingle();
  if (error) {
    if (String(error.code) === "23505") return openCaseFor(phone);
    throw new Error(error.message);
  }
  const c = data as SupportCase;
  await logEvent({ case_id: c.id, customer_phone: phone, kind: "opened", to_status: "in_progress", to_agent: c.owner_username, to_agent_name: c.owner_name, actor_username: opts.sentBy?.username ?? "system", actor_name: opts.sentBy?.name ?? null, reason: opts.sentBy ? `محوّل من الكول سنتر — ${opts.sentBy.name || opts.sentBy.username}` : "محوّل من الكول سنتر" });
  await logEvent({ case_id: c.id, customer_phone: phone, kind: "assigned", actor_username: opts.sentBy?.username, actor_name: opts.sentBy?.name, from_agent: opts.sentBy?.username, from_agent_name: opts.sentBy?.name, to_agent: c.owner_username, to_agent_name: c.owner_name, reason: "تحويل من الكول سنتر للدعم الفني" });
  return c;
}

/** A support agent replied: stamp the first response, and claim an unowned case. */
export async function recordSupportReply(phoneInput: string, agent: { username: string; name: string | null }) {
  const c = await openCaseFor(phoneInput);
  if (!c) return;
  const patch: Record<string, unknown> = {};
  if (!c.first_response_at) patch.first_response_at = new Date().toISOString();
  if (!c.owner_username) {
    patch.owner_username = agent.username.toLowerCase();
    patch.owner_name = agent.name;
  }
  if (Object.keys(patch).length) await patchCase(c.id, patch);
}

// ------------------------------------------------------------------ actions

const CASE_ERROR_EN: Record<string, string> = {
  already: "This chat is already escalated to the manager.",
  bad_action: "Unknown action.",
  bad_agent: "That person is not on the support team.",
  bad_device: "Pick a device from Birdie's product list.",
  bad_move: "That status change is not allowed from the current status.",
  invoice_required: "The receipt / invoice number is required.",
  manager_only: "Only the manager can do this.",
  no_agents: "No support agents are available.",
  no_case: "This customer has no open case.",
  not_escalated: "This chat is not escalated.",
  not_found: "Not found.",
  not_yours: "This chat is with another agent — only the manager can change it.",
  reason_required: "A reason is required.",
  same_agent: "The chat is already with that agent.",
  ticket_required: "Enter the maintenance ticket number."
};

export class CaseError extends Error {
  /** The same refusal in English, for the English screen. */
  en: string;
  constructor(public code: string, message: string, en?: string) {
    super(message);
    this.en = en || CASE_ERROR_EN[code] || message;
  }
}

function mustOwnOrManage(c: SupportCase, actor: Actor) {
  if (actor.manager) return;
  if (String(c.owner_username || "").toLowerCase() !== actor.username) {
    throw new CaseError("not_yours", "الشات ده مع موظف تاني — المدير بس يقدر يغيّر حالته.");
  }
}

const ALLOWED: Record<CaseStatus, CaseStatus[]> = {
  in_progress: ["no_answer", "maintenance", "escalated", "solved"],
  no_answer: ["in_progress", "maintenance", "solved", "escalated"],
  maintenance: ["in_progress", "solved", "escalated"],
  escalated: [], // only the manager's decision moves it
  solved: [],
};

export async function changeStatus(phone: string, to: CaseStatus, actor: Actor, opts: { ticket?: string | null; reason?: string | null } = {}) {
  const c = await openCaseFor(phone);
  if (!c) throw new CaseError("no_case", "مفيش حالة مفتوحة للعميل ده.");
  mustOwnOrManage(c, actor);
  if (to === "escalated") return escalate(phone, opts.reason || "", actor);
  if (!ALLOWED[c.status].includes(to)) throw new CaseError("bad_move", "الانتقال ده مش مسموح من الحالة الحالية.");

  const now = new Date().toISOString();
  if (to === "maintenance") {
    const ticket = await validTicket(opts.ticket);
    const u = await patchCase(c.id, { status: "maintenance", odoo_ticket: ticket.number, status_changed_at: now });
    await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "status", from_status: c.status, to_status: "maintenance", actor_username: actor.username, actor_name: actor.name, ref: ticket.number, reason: opts.reason || null });
    return u;
  }
  if (to === "solved") return solve(c, actor, opts.reason || null);
  const u = await patchCase(c.id, { status: to, status_changed_at: now });
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "status", from_status: c.status, to_status: to, actor_username: actor.username, actor_name: actor.name, reason: opts.reason || null });
  return u;
}

/**
 * The maintenance ticket number, as the agent typed it. Not looked up anywhere (owner,
 * 28 Nov: maintenance and renewals live in another Odoo) — it is recorded on the case
 * and the history, and lands in the manager's review list.
 */
async function validTicket(raw: string | null | undefined) {
  const n = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (n.length < 2) throw new CaseError("ticket_required", "لازم تكتب رقم تيكت الصيانة.");
  return { number: n };
}

async function solve(c: SupportCase, actor: Actor, note: string | null) {
  const now = new Date().toISOString();
  const u = await patchCase(c.id, { status: "solved", closed_at: now, closed_by: actor.username, status_changed_at: now });
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "status", from_status: c.status, to_status: "solved", actor_username: actor.username, actor_name: actor.name, reason: note });
  // Came from the call center → straight back to the agent who sent it.
  if (c.source === "call_center" && c.sent_by_username) {
    const sentBy = c.sent_by_username.toLowerCase();
    const { data: ag } = await db().from("call_center_agents").select("username, display_name, brand").eq("username", sentBy).maybeSingle();
    await db()
      .from("customer_owners")
      .update({ owner_username: sentBy, owner_name: ag?.display_name || c.sent_by_name, assigned_by: "support-resolved", previous_owner_username: null, previous_owner_name: null, handed_off_at: null, updated_at: now })
      .eq("customer_phone", c.customer_phone);
    await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "returned_to_sender", actor_username: actor.username, actor_name: actor.name, from_agent: c.owner_username, from_agent_name: c.owner_name, to_agent: sentBy, to_agent_name: ag?.display_name || c.sent_by_name, reason: "تم الحل — رجع للكول سنتر لنفس الموظف اللي بعته" });
  }
  return u;
}

export async function transferCase(phone: string, toUsername: string, reason: string, actor: Actor) {
  const c = await openCaseFor(phone);
  if (!c) throw new CaseError("no_case", "مفيش حالة مفتوحة للعميل ده.");
  mustOwnOrManage(c, actor);
  const why = String(reason || "").trim();
  if (why.length < 3) throw new CaseError("reason_required", "سبب النقل إجباري.");
  const roster = await supportRoster();
  const to = workers(roster).find((a) => a.username === String(toUsername || "").toLowerCase());
  if (!to) throw new CaseError("bad_agent", "الموظف ده مش في فريق الدعم.");
  if (to.username === String(c.owner_username || "").toLowerCase()) throw new CaseError("same_agent", "الشات أصلاً معاه.");
  if (to.on_break) throw new CaseError("on_break", `${to.name} في بريك دلوقتي.`, `${to.name} is on break right now.`);
  const u = await patchCase(c.id, { owner_username: to.username, owner_name: to.name, status: c.status === "no_answer" ? "in_progress" : c.status, status_changed_at: new Date().toISOString() });
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "transfer", actor_username: actor.username, actor_name: actor.name, from_agent: c.owner_username, from_agent_name: c.owner_name, to_agent: to.username, to_agent_name: to.name, reason: why, from_status: c.status, to_status: u.status });
  await mirrorOwner(c.customer_phone, { username: to.username, name: to.name }, "support-transfer");
  return u;
}

export async function escalate(phone: string, reason: string, actor: Actor) {
  const c = await openCaseFor(phone);
  if (!c) throw new CaseError("no_case", "مفيش حالة مفتوحة للعميل ده.");
  mustOwnOrManage(c, actor);
  if (c.status === "escalated") throw new CaseError("already", "الشات متصعّد للمدير بالفعل.");
  const why = String(reason || "").trim();
  if (why.length < 3) throw new CaseError("reason_required", "اكتب سبب التصعيد.");
  const u = await patchCase(c.id, { status: "escalated", escalated_by: c.owner_username, escalated_by_name: c.owner_name, escalation_reason: why, status_changed_at: new Date().toISOString() });
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "escalated", from_status: c.status, to_status: "escalated", actor_username: actor.username, actor_name: actor.name, from_agent: c.owner_username, from_agent_name: c.owner_name, reason: why });
  return u;
}

/** The manager's decision on an escalation: back to the same agent, solve it, or park it in maintenance. */
export async function decideEscalation(phone: string, decision: "return" | "solve" | "maintenance", actor: Actor, opts: { note?: string | null; ticket?: string | null } = {}) {
  if (!actor.manager) throw new CaseError("manager_only", "قرار التصعيد للمدير بس.");
  const c = await openCaseFor(phone);
  if (!c || c.status !== "escalated") throw new CaseError("not_escalated", "الشات ده مش في التصعيد.");
  const now = new Date().toISOString();
  if (decision === "return") {
    const back = c.escalated_by || c.owner_username;
    const roster = await supportRoster();
    const ag = roster.find((a) => a.username === String(back || "").toLowerCase());
    const u = await patchCase(c.id, { status: "in_progress", owner_username: ag?.username ?? back, owner_name: ag?.name ?? c.escalated_by_name ?? c.owner_name, status_changed_at: now });
    await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "escalation_returned", from_status: "escalated", to_status: "in_progress", actor_username: actor.username, actor_name: actor.name, to_agent: u.owner_username, to_agent_name: u.owner_name, reason: opts.note || "رجّعها المدير لنفس الموظف" });
    return u;
  }
  if (decision === "maintenance") {
    const ticket = await validTicket(opts.ticket);
    const u = await patchCase(c.id, { status: "maintenance", odoo_ticket: ticket.number, status_changed_at: now });
    await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "escalation_closed", from_status: "escalated", to_status: "maintenance", actor_username: actor.username, actor_name: actor.name, ref: ticket.number, reason: opts.note || null });
    return u;
  }
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "escalation_closed", from_status: "escalated", to_status: "solved", actor_username: actor.username, actor_name: actor.name, reason: opts.note || "قفلها المدير" });
  return solve(c, actor, opts.note || "قفلها المدير");
}

// ------------------------------------------------------------------ breaks + presence

export async function heartbeat(username: string) {
  await db().from("support_agent_state").upsert({ username: username.toLowerCase(), last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: "username" });
}

/**
 * Break on: the agent stops receiving new cases, and their In Progress cases move to
 * whoever is free (the customer is waiting on those). Parked cases — No Answer,
 * Maintenance, Escalated — stay with them; nobody is waiting on those right now.
 */
export async function startBreak(usernameInput: string, actor: Actor) {
  const username = usernameInput.toLowerCase();
  if (username !== actor.username && !actor.manager) throw new CaseError("manager_only", "المدير بس يقدر يفعّل البريك لموظف تاني.");
  const roster = await supportRoster();
  const me = roster.find((a) => a.username === username);
  if (!me) throw new CaseError("bad_agent", "الموظف ده مش في فريق الدعم.");
  if (me.on_break) return { moved: 0, kept: 0 };
  const now = new Date().toISOString();
  await db().from("support_agent_state").upsert({ username, on_break: true, break_since: now, break_set_by: actor.username, updated_at: now }, { onConflict: "username" });
  const { data: brk } = await db().from("support_breaks").insert({ username, started_at: now, started_by: actor.username }).select("id").maybeSingle();

  const { data: mine } = await db().from("support_cases").select(CASE_COLS).is("closed_at", null).eq("owner_username", username).eq("status", "in_progress");
  let moved = 0, kept = 0;
  for (const c of (mine || []) as SupportCase[]) {
    const to = await pickSupportAgent({ exclude: [username] });
    if (!to) { kept++; continue; }
    await patchCase(c.id, { owner_username: to.username, owner_name: to.name });
    await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "break_move", actor_username: actor.username, actor_name: actor.name, from_agent: username, from_agent_name: me.name, to_agent: to.username, to_agent_name: to.name, reason: username === actor.username ? "الموظف دخل بريك" : `المدير فعّل البريك لـ${me.name}` });
    await mirrorOwner(c.customer_phone, { username: to.username, name: to.name }, "support-break");
    moved++;
  }
  if (brk?.id) await db().from("support_breaks").update({ moved_cases: moved }).eq("id", brk.id);
  return { moved, kept };
}

export async function endBreak(usernameInput: string, actor: Actor) {
  const username = usernameInput.toLowerCase();
  if (username !== actor.username && !actor.manager) throw new CaseError("manager_only", "المدير بس يقدر ينهي البريك لموظف تاني.");
  const now = new Date().toISOString();
  await db().from("support_agent_state").upsert({ username, on_break: false, break_since: null, break_set_by: actor.username, last_seen_at: username === actor.username ? now : undefined, updated_at: now }, { onConflict: "username" });
  const { data: open } = await db().from("support_breaks").select("id").eq("username", username).is("ended_at", null).order("started_at", { ascending: false }).limit(1);
  if (open?.[0]) await db().from("support_breaks").update({ ended_at: now, ended_by: actor.username }).eq("id", open[0].id);
  return assignWaiting();
}

/** Unowned open cases (the whole team was on break) → whoever is free now. */
export async function assignWaiting() {
  const { data } = await db().from("support_cases").select(CASE_COLS).is("closed_at", null).is("owner_username", null).order("opened_at").limit(200);
  let assigned = 0;
  for (const c of (data || []) as SupportCase[]) {
    const r = await assignCase(c, null);
    if (!r) break;
    assigned++;
  }
  return { assigned };
}

// ------------------------------------------------------------------ the 5 PM rule

function cairoParts(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24 };
}

/**
 * Once a day at the manager's hour (17:00 Cairo by default): every In Progress case
 * whose LAST message is ours — the customer never answered — moves to No Answer.
 * `force` runs it now regardless of the hour (simulator / manager button).
 */
export async function noAnswerSweep(opts: { force?: boolean } = {}) {
  const settings = await getSettings();
  const now = cairoParts();
  if (!opts.force) {
    if (now.hour < settings.no_answer_hour) return { ran: false, reason: `before ${settings.no_answer_hour}:00 Cairo`, moved: 0 };
    if (settings.no_answer_last_run === now.date) return { ran: false, reason: "already ran today", moved: 0 };
  }
  const { data: cases } = await db().from("support_cases").select(CASE_COLS).is("closed_at", null).eq("status", "in_progress").limit(2000);
  const list = (cases || []) as SupportCase[];
  const phones = list.map((c) => c.customer_phone);
  const lastDir = new Map<string, string>();
  if (phones.length) {
    const { data: msgs } = await selectInChunks<{ customer_phone: string; direction: string; created_at: string; raw_payload: { instance?: string } | null }>(phones, (chunk) =>
      db()
        .from("whatsapp_messages")
        .select("customer_phone, direction, created_at, raw_payload")
        .in("customer_phone", chunk)
        .gte("created_at", new Date(Date.now() - 30 * 86400000).toISOString())
        .order("created_at", { ascending: false })
        .limit(5000),
    );
    for (const m of msgs) {
      const inst = String(m.raw_payload?.instance || "");
      if (inst && inst !== SUPPORT_INSTANCE) continue;
      if (!lastDir.has(m.customer_phone)) lastDir.set(m.customer_phone, m.direction);
    }
  }
  let moved = 0;
  for (const c of list) {
    if (lastDir.get(c.customer_phone) !== "outbound") continue;
    await patchCase(c.id, { status: "no_answer", status_changed_at: new Date().toISOString() });
    await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "status", from_status: "in_progress", to_status: "no_answer", actor_username: "system", actor_name: `النظام (الساعة ${settings.no_answer_hour})`, reason: "آخر رسالة من الموظف والعميل ما ردش" });
    moved++;
  }
  if (!opts.force) await db().from("support_settings").update({ no_answer_last_run: now.date }).eq("id", 1);
  return { ran: true, moved, checked: list.length };
}

/**
 * The older "Resolved" button (support-resolve) already handed the customer back to
 * the call-center agent; this closes the case to match, so both paths agree.
 */
export async function closeAfterResolve(phoneInput: string, actor: Actor, backTo: string | null) {
  const c = await openCaseFor(phoneInput);
  if (!c) return;
  const now = new Date().toISOString();
  await patchCase(c.id, { status: "solved", closed_at: now, closed_by: actor.username, status_changed_at: now });
  await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "status", from_status: c.status, to_status: "solved", actor_username: actor.username, actor_name: actor.name });
  if (backTo) await logEvent({ case_id: c.id, customer_phone: c.customer_phone, kind: "returned_to_sender", actor_username: actor.username, actor_name: actor.name, from_agent: c.owner_username, from_agent_name: c.owner_name, to_agent: backTo, reason: "تم الحل — رجع للكول سنتر لنفس الموظف اللي بعته" });
}
