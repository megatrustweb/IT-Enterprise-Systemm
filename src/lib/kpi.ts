import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * KPI engine — per-employee, per-department. Actuals are computed automatically
 * from live system data (calls from cc_cdr, owned customers), scored against
 * manual monthly targets the manager sets. Extensible: add more metric sources
 * (sales/donations/tickets) by extending METRICS + computeActuals.
 */
export type KpiMetric = {
  key: string;
  ar: string;
  en: string;
  unit: string;
  teams: string[]; // which teams this metric applies to
  higherIsBetter: boolean;
  defaultTarget: number;
};

export const KPI_METRICS: KpiMetric[] = [
  { key: "calls_total", ar: "إجمالي المكالمات", en: "Total calls", unit: "", teams: ["call_center", "sanad"], higherIsBetter: true, defaultTarget: 400 },
  { key: "calls_answered", ar: "مكالمات مردودة", en: "Answered calls", unit: "", teams: ["call_center", "sanad"], higherIsBetter: true, defaultTarget: 150 },
  { key: "talk_minutes", ar: "دقائق التحدث", en: "Talk minutes", unit: "د", teams: ["call_center", "sanad"], higherIsBetter: true, defaultTarget: 1500 },
  { key: "connect_ratio", ar: "نسبة الرد", en: "Connect ratio", unit: "%", teams: ["call_center", "sanad"], higherIsBetter: true, defaultTarget: 40 },
  { key: "owned_customers", ar: "العملاء", en: "Customers", unit: "", teams: ["call_center", "sanad", "moderation", "birdie_support"], higherIsBetter: true, defaultTarget: 50 },
];

export function metricsForTeam(team: string): KpiMetric[] {
  const t = String(team || "").toLowerCase();
  return KPI_METRICS.filter((m) => m.teams.includes(t));
}

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** [start, end) ISO bounds for a YYYY-MM period. */
export function periodBounds(period: string): { start: string; end: string } {
  const [y, m] = period.split("-").map(Number);
  const start = new Date(Date.UTC(y, (m || 1) - 1, 1));
  const end = new Date(Date.UTC(y, m || 1, 1));
  return { start: start.toISOString(), end: end.toISOString() };
}

export type AgentActuals = Record<string, number>;

/** Actuals per agent_username for a month, from cc_cdr + customer_owners. */
export async function computeActuals(period: string): Promise<Map<string, AgentActuals>> {
  const supabase = admin();
  const out = new Map<string, AgentActuals>();
  if (!supabase) return out;
  const { start, end } = periodBounds(period);

  // Calls (cc_cdr) — total / answered / talk seconds per agent.
  const { data: cdr } = await supabase
    .from("cc_cdr")
    .select("agent_username, answered, billsec")
    .gte("calldate", start)
    .lt("calldate", end)
    .limit(100000);
  for (const r of cdr || []) {
    const u = String((r as { agent_username?: string }).agent_username || "").toLowerCase();
    if (!u) continue;
    const a = out.get(u) || {};
    a.calls_total = (a.calls_total || 0) + 1;
    if ((r as { answered?: boolean }).answered) {
      a.calls_answered = (a.calls_answered || 0) + 1;
      a.talk_minutes = (a.talk_minutes || 0) + Number((r as { billsec?: number }).billsec || 0) / 60;
    }
    out.set(u, a);
  }
  // Derived: connect ratio + round talk minutes.
  for (const a of out.values()) {
    a.connect_ratio = a.calls_total ? Math.round(((a.calls_answered || 0) / a.calls_total) * 100) : 0;
    a.talk_minutes = Math.round(a.talk_minutes || 0);
  }

  // Owned customers (snapshot) per agent.
  const { data: owners } = await supabase.from("customer_owners").select("owner_username").limit(100000);
  for (const o of owners || []) {
    const u = String((o as { owner_username?: string }).owner_username || "").toLowerCase();
    if (!u) continue;
    const a = out.get(u) || {};
    a.owned_customers = (a.owned_customers || 0) + 1;
    out.set(u, a);
  }
  return out;
}

/** Targets for a period → map "username|metric" → {target, weight}. */
export async function loadTargets(period: string): Promise<Map<string, { target: number; weight: number }>> {
  const supabase = admin();
  const map = new Map<string, { target: number; weight: number }>();
  if (!supabase) return map;
  const { data } = await supabase.from("kpi_targets").select("agent_username, metric_key, target, weight").eq("period", period);
  for (const t of data || []) {
    const r = t as { agent_username: string; metric_key: string; target: number; weight: number };
    map.set(`${String(r.agent_username).toLowerCase()}|${r.metric_key}`, { target: Number(r.target), weight: Number(r.weight) });
  }
  return map;
}

/** attainment% (capped 0..150) for a metric value vs target. */
export function attainment(actual: number, target: number): number {
  if (!target || target <= 0) return actual > 0 ? 100 : 0;
  return Math.max(0, Math.min(150, Math.round((actual / target) * 100)));
}
