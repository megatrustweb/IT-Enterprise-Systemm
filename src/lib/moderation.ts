/**
 * Moderation roster — the WhatsApp sales team, resolved DYNAMICALLY from the
 * agents table so a moderator the manager onboards works immediately (no code
 * change). Each agent is mapped to their Odoo salesperson user (by email login),
 * which is what keeps the pipeline and per-moderator reporting accurate.
 */
import { createClient } from "@supabase/supabase-js";
import { odooUserIdByEmail } from "@/lib/odoo";

export type Moderator = { username: string; email: string; odooUid: number; name: string };

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * The moderation AGENTS (managers excluded) who receive leads, each resolved to
 * their Odoo user id. Only agents that already have an Odoo salesperson are
 * returned (so assignment always sets a real user_id).
 *
 * Called with no argument it is the full roster, suspended (paused) moderators
 * included: the targets, the agents list and the commission report use that.
 * Code that GIVES OUT new leads calls fetchActiveModerators() below.
 */
export async function fetchModerators(opts: { activeOnly?: boolean } = {}): Promise<Moderator[]> {
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase
    .from("call_center_agents")
    .select("username, display_name, email, role, status")
    .eq("team", "moderation");
  const rows = (data || []).filter(
    (a) =>
      String(a.role || "").toLowerCase() !== "manager" &&
      (opts.activeOnly
        ? String(a.status || "active").toLowerCase() === "active"
        : String(a.status || "active").toLowerCase() !== "inactive") &&
      a.email,
  );
  const out: Moderator[] = [];
  for (const a of rows) {
    const odooUid = await odooUserIdByEmail(a.email);
    if (odooUid) out.push({ username: String(a.username), email: String(a.email), odooUid, name: String(a.display_name || a.username) });
  }
  return out;
}

/**
 * The moderators new leads may be ASSIGNED to (the auto pick and the bulk upload):
 * active ones only. "paused" is how an account is suspended (the status CHECK allows
 * only active|paused), and a suspended moderator must not be handed new leads.
 */
export function fetchActiveModerators(): Promise<Moderator[]> {
  return fetchModerators({ activeOnly: true });
}
