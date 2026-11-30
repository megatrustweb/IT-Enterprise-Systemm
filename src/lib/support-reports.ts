import { supportDb, supportRoster, OPEN_STATUSES, type SupportCase } from "@/lib/support-cases";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";

/**
 * The support manager's numbers (MC-SUP-01 §3, tasks 10-11, 15, 22). Everything is
 * computed from support_cases + support_case_events + support_breaks for a period,
 * so the screen, the transfer report and the Excel export always agree.
 */

const TZ = "Africa/Cairo";
const MIN = 60_000;

function db() {
  const c = supportDb();
  if (!c) throw new Error("database not configured");
  return c;
}

/** Midnight Cairo of the day containing `d`, as a UTC instant. */
function cairoMidnight(d: Date): Date {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const sinceMidnight = ((Number(p.hour) % 24) * 60 + Number(p.minute)) * MIN + d.getUTCSeconds() * 1000 + d.getUTCMilliseconds();
  return new Date(d.getTime() - sinceMidnight);
}

export type Period = "day" | "week" | "month" | "custom";
export function periodRange(period: Period, from?: string | null, to?: string | null): { from: string; to: string; label: string; label_en: string } {
  const now = new Date();
  const today = cairoMidnight(now);
  if (period === "custom" && from && to) {
    const f = cairoMidnight(new Date(`${from}T12:00:00Z`));
    const t = new Date(cairoMidnight(new Date(`${to}T12:00:00Z`)).getTime() + 86400000);
    return { from: f.toISOString(), to: t.toISOString(), label: `${from} → ${to}`, label_en: `${from} → ${to}` };
  }
  if (period === "week") return { from: new Date(today.getTime() - 6 * 86400000).toISOString(), to: now.toISOString(), label: "آخر 7 أيام", label_en: "Last 7 days" };
  if (period === "month") return { from: new Date(today.getTime() - 29 * 86400000).toISOString(), to: now.toISOString(), label: "آخر 30 يوم", label_en: "Last 30 days" };
  return { from: today.toISOString(), to: now.toISOString(), label: "النهارده", label_en: "Today" };
}

type Ev = {
  case_id: number | null;
  customer_phone: string;
  at: string;
  kind: string;
  actor_username: string | null;
  actor_name: string | null;
  from_status: string | null;
  to_status: string | null;
  from_agent: string | null;
  from_agent_name: string | null;
  to_agent: string | null;
  to_agent_name: string | null;
  reason: string | null;
  ref: string | null;
};
const EV_COLS = "case_id, customer_phone, at, kind, actor_username, actor_name, from_status, to_status, from_agent, from_agent_name, to_agent, to_agent_name, reason, ref";
const CASE_COLS = "id, customer_phone, customer_name, status, owner_username, owner_name, source, sent_by_username, sent_by_name, odoo_ticket, escalated_by, escalated_by_name, escalation_reason, opened_at, first_response_at, status_changed_at, closed_at, closed_by";

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.floor(s.length / 2)]);
};

export type AgentStats = {
  username: string;
  name: string;
  role: string;
  online: boolean;
  on_break: boolean;
  break_since: string | null;
  last_seen_at: string | null;
  new_cases: number;
  solved: number;
  open_now: Record<string, number>;
  no_answer: number;
  maintenance: number;
  escalated: number;
  transfers_out: number;
  transfers_in: number;
  messages_sent: number;
  first_response_avg_min: number | null;
  first_response_median_min: number | null;
  resolution_avg_min: number | null;
  solve_rate: number | null;
  no_answer_rate: number | null;
  break_minutes: number;
};

export async function supportDashboard(period: Period, from?: string | null, to?: string | null) {
  const range = periodRange(period, from, to);
  const [roster, evRes, openedRes, closedRes, openNowRes, breaksRes, msgsRes] = await Promise.all([
    supportRoster(),
    db().from("support_case_events").select(EV_COLS).gte("at", range.from).lt("at", range.to).order("at").limit(20000),
    db().from("support_cases").select(CASE_COLS).gte("opened_at", range.from).lt("opened_at", range.to).limit(20000),
    db().from("support_cases").select(CASE_COLS).gte("closed_at", range.from).lt("closed_at", range.to).limit(20000),
    db().from("support_cases").select(CASE_COLS).is("closed_at", null).limit(5000),
    db().from("support_breaks").select("username, started_at, ended_at").lt("started_at", range.to).or(`ended_at.is.null,ended_at.gte.${range.from}`).limit(5000),
    db().from("whatsapp_messages").select("agent_id, raw_payload").eq("direction", "outbound").gte("created_at", range.from).lt("created_at", range.to).filter("raw_payload->>instance", "eq", SUPPORT_INSTANCE).limit(20000),
  ]);
  const events = (evRes.data || []) as Ev[];
  const opened = (openedRes.data || []) as SupportCase[];
  const closed = (closedRes.data || []) as SupportCase[];
  const openNow = (openNowRes.data || []) as SupportCase[];

  const stats = new Map<string, AgentStats>();
  for (const a of roster) {
    stats.set(a.username, {
      username: a.username, name: a.name, role: a.role, online: a.online, on_break: a.on_break, break_since: a.break_since, last_seen_at: a.last_seen_at,
      new_cases: 0, solved: 0, open_now: Object.fromEntries(OPEN_STATUSES.map((s) => [s, 0])), no_answer: 0, maintenance: 0, escalated: 0,
      transfers_out: 0, transfers_in: 0, messages_sent: 0, first_response_avg_min: null, first_response_median_min: null, resolution_avg_min: null,
      solve_rate: null, no_answer_rate: null, break_minutes: 0,
    });
  }
  const S = (u: string | null | undefined) => stats.get(String(u || "").toLowerCase());

  for (const e of events) {
    // A new case reaches an agent once: when it opens with them, or — if it opened
    // while the whole team was on break — when the system hands it out later.
    if ((e.kind === "opened" || e.kind === "auto_assigned" || (e.kind === "assigned" && !e.from_agent)) && S(e.to_agent)) S(e.to_agent)!.new_cases++;
    if (e.kind === "status" && e.to_status === "no_answer") { const c = openNow.find((x) => x.id === e.case_id) || closed.find((x) => x.id === e.case_id); const who = S(c?.owner_username); if (who) who.no_answer++; }
    if ((e.kind === "status" || e.kind === "escalation_closed") && e.to_status === "maintenance") { const who = S(e.actor_username); if (who) who.maintenance++; }
    if (e.kind === "escalated" && S(e.from_agent)) S(e.from_agent)!.escalated++;
    if (e.kind === "transfer" || e.kind === "break_move") {
      if (S(e.from_agent)) S(e.from_agent)!.transfers_out++;
      if (S(e.to_agent)) S(e.to_agent)!.transfers_in++;
    }
  }
  for (const c of openNow) { const who = S(c.owner_username); if (who && who.open_now[c.status] !== undefined) who.open_now[c.status]++; }
  for (const c of closed) { const who = S(c.owner_username); if (who) who.solved++; }
  for (const m of msgsRes.data || []) { const who = S(m.agent_id as string); if (who) who.messages_sent++; }

  const fr = new Map<string, number[]>();
  for (const c of opened) {
    if (!c.first_response_at || !c.owner_username) continue;
    const mins = (Date.parse(c.first_response_at) - Date.parse(c.opened_at)) / MIN;
    if (mins >= 0) (fr.get(c.owner_username.toLowerCase()) || fr.set(c.owner_username.toLowerCase(), []).get(c.owner_username.toLowerCase())!).push(mins);
  }
  const rs = new Map<string, number[]>();
  for (const c of closed) {
    if (!c.owner_username || !c.closed_at) continue;
    const mins = (Date.parse(c.closed_at) - Date.parse(c.opened_at)) / MIN;
    (rs.get(c.owner_username.toLowerCase()) || rs.set(c.owner_username.toLowerCase(), []).get(c.owner_username.toLowerCase())!).push(mins);
  }
  const rangeFrom = Date.parse(range.from), rangeTo = Date.parse(range.to);
  for (const b of breaksRes.data || []) {
    const who = S(b.username as string);
    if (!who) continue;
    const st = Math.max(Date.parse(String(b.started_at)), rangeFrom);
    const en = Math.min(b.ended_at ? Date.parse(String(b.ended_at)) : Date.now(), rangeTo);
    if (en > st) who.break_minutes += Math.round((en - st) / MIN);
  }
  for (const s of stats.values()) {
    const f = fr.get(s.username) || [];
    s.first_response_avg_min = avg(f);
    s.first_response_median_min = median(f);
    s.resolution_avg_min = avg(rs.get(s.username) || []);
    const handled = s.new_cases + s.transfers_in;
    s.solve_rate = handled ? Math.round((s.solved / handled) * 100) : null;
    s.no_answer_rate = handled ? Math.round((s.no_answer / handled) * 100) : null;
  }

  // Team totals.
  const allFr = [...fr.values()].flat();
  const allRs = [...rs.values()].flat();
  const totals = {
    new_cases: opened.length,
    solved: closed.length,
    open_now: Object.fromEntries(OPEN_STATUSES.map((st) => [st, openNow.filter((c) => c.status === st).length])),
    unassigned: openNow.filter((c) => !c.owner_username).length,
    from_call_center: opened.filter((c) => c.source === "call_center").length,
    transfers: events.filter((e) => e.kind === "transfer").length,
    break_moves: events.filter((e) => e.kind === "break_move").length,
    escalations: events.filter((e) => e.kind === "escalated").length,
    no_answer_moves: events.filter((e) => e.kind === "status" && e.to_status === "no_answer").length,
    first_response_avg_min: avg(allFr),
    first_response_median_min: median(allFr),
    resolution_avg_min: avg(allRs),
    solve_rate: opened.length ? Math.round((opened.filter((c) => c.closed_at && Date.parse(c.closed_at) < rangeTo).length / opened.length) * 100) : null,
  };

  // Day-by-day series for the chart (Cairo days).
  const days: { day: string; opened: number; solved: number }[] = [];
  for (let t = cairoMidnight(new Date(rangeFrom)).getTime(); t < rangeTo; t += 86400000) {
    const end = t + 86400000;
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(t + 12 * 3600000));
    days.push({
      day,
      opened: opened.filter((c) => { const x = Date.parse(c.opened_at); return x >= t && x < end; }).length,
      solved: closed.filter((c) => { const x = Date.parse(String(c.closed_at)); return x >= t && x < end; }).length,
    });
  }

  const escalations = openNow
    .filter((c) => c.status === "escalated")
    .map((c) => ({ phone: c.customer_phone, name: c.customer_name, by: c.escalated_by_name || c.escalated_by, reason: c.escalation_reason, since: c.status_changed_at, opened_at: c.opened_at }));

  return { range, agents: [...stats.values()], totals, days, escalations };
}

/** Task 15: every move of a chat between people — who, to whom, why, when, and how it ended. */
export async function transfersReport(period: Period, from?: string | null, to?: string | null, kinds = ["transfer", "break_move", "assigned", "returned_to_sender", "escalated", "escalation_returned", "escalation_closed"]) {
  const range = periodRange(period, from, to);
  const { data } = await db().from("support_case_events").select(EV_COLS).in("kind", kinds).gte("at", range.from).lt("at", range.to).order("at", { ascending: false }).limit(5000);
  const events = (data || []) as Ev[];
  const ids = [...new Set(events.map((e) => e.case_id).filter(Boolean))] as number[];
  const cases = new Map<number, SupportCase>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data: cs } = await db().from("support_cases").select(CASE_COLS).in("id", ids.slice(i, i + 150));
    for (const c of (cs || []) as SupportCase[]) cases.set(c.id, c);
  }
  return {
    range,
    rows: events.map((e) => {
      const c = e.case_id ? cases.get(e.case_id) : undefined;
      return {
        at: e.at,
        kind: e.kind,
        phone: e.customer_phone,
        customer: c?.customer_name || null,
        from: e.from_agent_name || e.from_agent || (e.kind === "escalated" ? e.actor_name : null),
        to: e.to_agent_name || e.to_agent || (e.kind === "escalated" ? "المدير" : null),
        by: e.actor_name || e.actor_username,
        reason: e.reason,
        ref: e.ref,
        result: c ? c.status : null,
        case_closed_at: c?.closed_at || null,
      };
    }),
  };
}

/** Task 22: everything about one customer — every case, every move, tickets, renewals. */
export async function customerHistory(phone: string) {
  const [cases, events, renewals, owner, msgs, convo] = await Promise.all([
    db().from("support_cases").select(CASE_COLS).eq("customer_phone", phone).order("opened_at", { ascending: false }).limit(200),
    db().from("support_case_events").select(EV_COLS).eq("customer_phone", phone).order("at", { ascending: false }).limit(1000),
    db().from("support_renewals").select("id, device, product, plan, renewal_due, amount, status, owner_name, invoice_ref, paid_at, support_case_id").eq("customer_phone", phone).order("renewal_due", { ascending: false }),
    db().from("customer_owners").select("owner_username, owner_name, assigned_by, first_contact_at, previous_owner_name, customer_name").eq("customer_phone", phone).maybeSingle(),
    db().from("whatsapp_messages").select("id", { count: "exact", head: true }).eq("customer_phone", phone),
    db().from("whatsapp_conversations").select("customer_name, instance, created_at, last_message_at").eq("customer_phone", phone),
  ]);
  const cs = (cases.data || []) as SupportCase[];
  return {
    phone,
    name: cs[0]?.customer_name || owner.data?.customer_name || convo.data?.[0]?.customer_name || null,
    owner: owner.data || null,
    lines: convo.data || [],
    messages: msgs.count ?? 0,
    cases: cs,
    events: events.data || [],
    renewals: renewals.data || [],
    maintenance_tickets: [...new Set(cs.map((c) => c.odoo_ticket).filter(Boolean))],
  };
}
