import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { SessionPayload } from "@/lib/session";

/**
 * Database-driven RBAC. Roles → allowed dashboard paths + capabilities, and
 * users → roles. Single source of truth (tables: rbac_roles, rbac_role_paths,
 * rbac_role_caps, rbac_user_roles) that replaces the scattered hardcoded
 * allowlists. Server-side authorization is enforced from the signed session's
 * username (never client-supplied values).
 */
function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Role keys assigned to a username. */
export async function getUserRoles(username: string): Promise<string[]> {
  const supabase = admin();
  const u = String(username || "").toLowerCase();
  if (!supabase || !u) return [];
  const { data } = await supabase.from("rbac_user_roles").select("role_key").eq("username", u);
  return (data || []).map((r) => String((r as { role_key: string }).role_key));
}

/** Allowed dashboard path prefixes for a username (["*"] = everything). */
export async function getUserPaths(username: string): Promise<string[]> {
  const roles = await getUserRoles(username);
  if (!roles.length) return [];
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase.from("rbac_role_paths").select("path").in("role_key", roles);
  return Array.from(new Set((data || []).map((r) => String((r as { path: string }).path))));
}

/** Capabilities for a username (["*"] = all). */
export async function getUserCaps(username: string): Promise<string[]> {
  const roles = await getUserRoles(username);
  if (!roles.length) return [];
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase.from("rbac_role_caps").select("cap").in("role_key", roles);
  return Array.from(new Set((data || []).map((r) => String((r as { cap: string }).cap))));
}

/** Does the SESSION user have a capability? Admin (session.r) always passes. */
export async function sessionHasCap(session: SessionPayload | null, cap: string): Promise<boolean> {
  if (!session?.u) return false;
  if (String(session.r || "").toLowerCase() === "admin") return true;
  const caps = await getUserCaps(String(session.u));
  return caps.includes("*") || caps.includes(cap);
}

/** Is a dashboard path allowed for a username? "*" grants all; prefix match otherwise. */
export function pathAllowed(paths: string[], pathname: string): boolean {
  if (paths.includes("*")) return true;
  if (pathname === "/dashboard") return paths.includes("/dashboard");
  return paths.some((p) => p !== "/dashboard" && pathname.startsWith(p));
}

/**
 * May the signed-in user reach a management dashboard PAGE — and therefore its
 * backing API? The deny-by-default middleware only proves a caller is signed in;
 * a sensitive /api route (employees CRUD, departments, HR, subscriptions) must
 * additionally match the SAME audience the page is gated to, or any agent could
 * call it directly past the page they can't open.
 *
 * This is a UNION of every way page access is granted, so it can never block a
 * user the middleware would let onto the page: admin / it_staff login role, an
 * RBAC path grant (rbac_user_roles → rbac_role_paths), or the legacy
 * call_center_agents.allowed_paths. Identity is the signed session's username
 * only — never a client-supplied value.
 */
export async function sessionCanAccessPage(
  session: SessionPayload | null,
  pathname: string,
): Promise<boolean> {
  if (!session?.u) return false;
  const role = String(session.r || "").toLowerCase();
  if (role === "admin" || role === "it_staff") return true;
  const u = String(session.u).toLowerCase();
  // RBAC-driven dashboard paths.
  if (pathAllowed(await getUserPaths(u), pathname)) return true;
  // Legacy per-agent allow-list.
  const supabase = admin();
  if (supabase) {
    const { data } = await supabase
      .from("call_center_agents")
      .select("allowed_paths")
      .eq("username", u)
      .maybeSingle();
    const paths = Array.isArray((data as { allowed_paths?: unknown } | null)?.allowed_paths)
      ? (data as { allowed_paths: string[] }).allowed_paths
      : [];
    if (pathAllowed(paths, pathname)) return true;
  }
  return false;
}
