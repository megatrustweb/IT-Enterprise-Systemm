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
