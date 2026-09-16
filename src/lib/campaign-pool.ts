import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The campaign agent pool: the sales Call Center (birdie/melsya) + ALL Moderation,
 * EXCLUDING managers and inactive agents — and NOT Technical Support (birdie_support)
 * or any other team. This is the single source of truth for "who counts as a campaign
 * agent" (inbound distribution, the monitor inbox, analytics, and AI analysis all use
 * the same set), so Support agents like Karim never leak into campaign views.
 */
export async function campaignPoolUsernames(supabase: SupabaseClient): Promise<Set<string>> {
  const { data } = await supabase
    .from("call_center_agents")
    .select("username, team, brand, role, status")
    .in("team", ["moderation", "call_center"]);
  const set = new Set<string>();
  for (const a of data || []) {
    const role = String((a as { role?: string }).role || "").toLowerCase();
    const status = String((a as { status?: string }).status || "active").toLowerCase();
    if (role === "manager" || status === "inactive") continue;
    const team = (a as { team?: string }).team;
    const brand = String((a as { brand?: string }).brand || "").toLowerCase();
    if (team === "call_center" && !["birdie", "melsya"].includes(brand)) continue;
    set.add(String((a as { username: string }).username || "").toLowerCase());
  }
  return set;
}
