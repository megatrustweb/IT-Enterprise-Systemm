/**
 * Client helper for the shared admin-action gate.
 *
 * Replaces the old in-browser `if (password !== "5608300")` checks (delete asset
 * / delete employee / archive subscription / IT-access reveal / …): the secret is
 * no longer shipped in the bundle. It delegates to the existing server guard
 * `/api/admin/verify-delete-password`, which does a constant-time compare against
 * the `ADMIN_DELETE_PASSWORD` env var (no hardcoded fallback — fail-closed if it
 * is unset). Returns true only when the server confirms the supplied password.
 */
export async function verifyAdminGate(password: string | null | undefined): Promise<boolean> {
  if (!password) return false;
  try {
    const res = await fetch("/api/admin/verify-delete-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const data = await res.json().catch(() => null);
    return res.ok && data?.ok === true;
  } catch {
    return false;
  }
}
