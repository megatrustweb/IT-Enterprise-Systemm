import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Manager-level call metrics — now backed by REAL CDR (table `cc_cdr`, synced
 * from the office PBX) instead of the app's hand-logged manual-call tables, so
 * the numbers reflect what actually happened on the phones. One row per call,
 * already resolved to an agent (agent_username) with direction + answered +
 * billsec (talk seconds).
 */

export type CallScope = "all" | "egypt" | "ksa";

export type CallStatTotals = {
  total: number;
  inbound: number;
  outbound: number;
  answered: number;
  missed: number;
  talkSeconds: number;
};

export type AgentCallStats = CallStatTotals & {
  username: string;
  name: string;
  extension: string | null;
};

export type RecentCall = {
  calldate: string | null;
  agent_username: string | null;
  agent_name: string;
  direction: string | null;
  customer_number: string | null;
  billsec: number | null;
  disposition: string | null;
};

export type CallCenterOverview = {
  totals: CallStatTotals;
  byAgent: AgentCallStats[];
  byDay: Array<{ day: string; total: number; answered: number; inbound: number }>;
  recent: RecentCall[];
};

type CdrRow = {
  agent_username: string | null;
  agent_extension: string | null;
  direction: string | null;
  answered: boolean | null;
  billsec: number | null;
  calldate: string | null;
  customer_number: string | null;
  disposition: string | null;
};

const RECENT_LIMIT = 200;

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const EMPTY_TOTALS = (): CallStatTotals => ({
  total: 0, inbound: 0, outbound: 0, answered: 0, missed: 0, talkSeconds: 0,
});

function fold(t: CallStatTotals, row: CdrRow) {
  const inbound = String(row.direction) === "in";
  const answered = Boolean(row.answered);
  t.total += 1;
  if (inbound) t.inbound += 1; else t.outbound += 1;
  if (answered) t.answered += 1; else t.missed += 1;
  t.talkSeconds += Number(row.billsec || 0);
}

/**
 * Roll up real call activity over the [from, to) window. `allowedUsernames`
 * (from the caller's brand/region scope) limits which agents are counted;
 * undefined = every agent.
 */
export async function getCallCenterOverview(params: {
  from: string; // ISO
  to: string; // ISO (exclusive)
  allowedUsernames?: Set<string>;
}): Promise<{ data: CallCenterOverview | null; error: { message: string } | null }> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" } };

  const allow = params.allowedUsernames;
  const totals = EMPTY_TOTALS();
  const perAgent = new Map<string, AgentCallStats>();
  const perDay = new Map<string, { day: string; total: number; answered: number; inbound: number }>();
  const recent: RecentCall[] = [];

  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("cc_cdr")
      .select("agent_username, agent_extension, direction, answered, billsec, calldate, customer_number, disposition")
      .gte("calldate", params.from)
      .lt("calldate", params.to)
      .not("agent_username", "is", null)
      .order("calldate", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) return { data: null, error: { message: error.message } };
    const rows = (data ?? []) as CdrRow[];
    for (const row of rows) {
      const key = String(row.agent_username || "unknown");
      if (allow && !allow.has(key)) continue;

      fold(totals, row);

      if (recent.length < RECENT_LIMIT) {
        recent.push({
          calldate: row.calldate,
          agent_username: row.agent_username,
          agent_name: key,
          direction: row.direction,
          customer_number: row.customer_number,
          billsec: row.billsec,
          disposition: row.disposition,
        });
      }

      let a = perAgent.get(key);
      if (!a) {
        a = { ...EMPTY_TOTALS(), username: key, name: key, extension: row.agent_extension ?? null };
        perAgent.set(key, a);
      }
      fold(a, row);

      const day = String(row.calldate || "").slice(0, 10);
      if (day) {
        let d = perDay.get(day);
        if (!d) { d = { day, total: 0, answered: 0, inbound: 0 }; perDay.set(day, d); }
        d.total += 1;
        if (row.answered) d.answered += 1;
        if (String(row.direction) === "in") d.inbound += 1;
      }
    }
    if (rows.length < pageSize) break;
  }

  const byAgent = [...perAgent.values()].sort((a, b) => b.total - a.total);
  const byDay = [...perDay.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
  return { data: { totals, byAgent, byDay, recent }, error: null };
}
