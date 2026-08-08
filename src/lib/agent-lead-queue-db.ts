import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Per-agent lead dialing queue. An agent uploads their own leads (Excel) and works
 * them from the "CRM Leads" tab: a real conversation (answered ≥ CONNECTED_SECONDS)
 * marks the lead DONE and drops it off the list; a miss (no answer / < RETRY_SECONDS)
 * pushes it to the BOTTOM so they can try again later.
 */
export type LeadQueueStatus = "pending" | "retry" | "done";

export type LeadQueueRow = {
  id: number;
  agent_username: string;
  phone: string;
  name: string | null;
  brand: string | null;
  status: LeadQueueStatus;
  attempts: number;
  last_outcome: string | null;
  last_call_at: string | null;
  created_at: string;
  updated_at: string;
};

/** A real, productive conversation: answered AND lasted at least this long → DONE. */
export const CONNECTED_SECONDS = 50;
/** Answered but shorter than this (or not answered) → a miss → retry at the bottom. */
export const RETRY_SECONDS = 20;

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Open leads for the agent, pending first, retries pushed to the bottom. */
export async function listQueue(agentUsername: string): Promise<LeadQueueRow[]> {
  const supabase = admin();
  if (!supabase) return [];
  const uname = String(agentUsername || "").toLowerCase();
  const { data } = await supabase
    .from("agent_lead_queue")
    .select("*")
    .eq("agent_username", uname)
    .neq("status", "done")
    // pending (retry=false) sort before retry (retry=true); within each group the
    // oldest-touched first, so a just-retried lead lands at the very bottom.
    .order("status", { ascending: true }) // "pending" < "retry" alphabetically
    .order("last_call_at", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: true })
    .limit(2000);
  return (data || []) as LeadQueueRow[];
}

/** {total, done, remaining} for the agent's queue counter. */
export async function queueCounts(agentUsername: string): Promise<{ total: number; done: number; remaining: number }> {
  const supabase = admin();
  if (!supabase) return { total: 0, done: 0, remaining: 0 };
  const uname = String(agentUsername || "").toLowerCase();
  const [{ count: total }, { count: done }] = await Promise.all([
    supabase.from("agent_lead_queue").select("*", { count: "exact", head: true }).eq("agent_username", uname),
    supabase.from("agent_lead_queue").select("*", { count: "exact", head: true }).eq("agent_username", uname).eq("status", "done"),
  ]);
  const t = total ?? 0;
  const d = done ?? 0;
  return { total: t, done: d, remaining: Math.max(0, t - d) };
}

/** Upsert many leads for an agent (dedup per (agent, phone)); returns how many are new. */
export async function upsertQueueLeads(
  agentUsername: string,
  brand: string | null,
  leads: Array<{ phone: string; name?: string | null }>,
): Promise<{ inserted: number; total: number }> {
  const supabase = admin();
  if (!supabase) return { inserted: 0, total: 0 };
  const uname = String(agentUsername || "").toLowerCase();

  const { data: existingRows } = await supabase
    .from("agent_lead_queue")
    .select("phone")
    .eq("agent_username", uname);
  const existing = new Set((existingRows || []).map((r) => String((r as { phone: string }).phone)));

  const seen = new Set<string>();
  const fresh: Array<{ agent_username: string; phone: string; name: string | null; brand: string | null }> = [];
  for (const l of leads) {
    const phone = String(l.phone || "").replace(/[^\d]/g, "");
    if (!phone || seen.has(phone) || existing.has(phone)) continue;
    seen.add(phone);
    fresh.push({ agent_username: uname, phone, name: l.name || null, brand });
  }
  if (fresh.length) {
    // Chunk to keep the payload sane.
    for (let i = 0; i < fresh.length; i += 500) {
      await supabase.from("agent_lead_queue").insert(fresh.slice(i, i + 500));
    }
  }
  return { inserted: fresh.length, total: leads.length };
}

/**
 * Record the outcome of a call to a queued number.
 *  - answered AND talkSeconds ≥ CONNECTED_SECONDS → DONE (drops off the list)
 *  - otherwise → retry, attempts++, pushed to the bottom.
 */
export async function markQueueOutcome(
  agentUsername: string,
  phone: string,
  opts: { answered: boolean; talkSeconds: number },
): Promise<{ status: LeadQueueStatus } | null> {
  const supabase = admin();
  if (!supabase) return null;
  const uname = String(agentUsername || "").toLowerCase();
  const p = String(phone || "").replace(/[^\d]/g, "");
  if (!p) return null;

  const { data: rows } = await supabase
    .from("agent_lead_queue")
    .select("id, attempts")
    .eq("agent_username", uname)
    .eq("phone", p)
    .limit(1);
  const row = (rows || [])[0] as { id: number; attempts: number } | undefined;
  if (!row) return null;

  const done = opts.answered && opts.talkSeconds >= CONNECTED_SECONDS;
  const status: LeadQueueStatus = done ? "done" : "retry";
  const nowIso = new Date().toISOString();
  await supabase
    .from("agent_lead_queue")
    .update({
      status,
      attempts: (row.attempts || 0) + 1,
      last_outcome: opts.answered ? `answered ${Math.round(opts.talkSeconds)}s` : "no answer",
      last_call_at: nowIso,
      updated_at: nowIso,
    })
    .eq("id", row.id);
  return { status };
}
