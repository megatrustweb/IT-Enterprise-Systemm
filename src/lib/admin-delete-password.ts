import { safeEqual } from "@/lib/safe-compare";

/**
 * Delete-guard: any CRM delete must carry the admin delete password.
 *
 * Configured ONLY by ADMIN_DELETE_PASSWORD. There used to be a hardcoded fallback
 * in this file, which meant the real password sat in the git history and in every
 * built bundle on disk — anyone who could read the repository could delete CRM
 * records. If the variable is unset the guard now refuses everything, which stops
 * deletes rather than allowing them.
 */
function expectedPassword(): string {
  return (process.env.ADMIN_DELETE_PASSWORD || "").trim();
}

export function verifyAdminDeletePassword(provided: string | null | undefined): boolean {
  return safeEqual(String(provided ?? "").trim(), expectedPassword());
}

/** Is the guard usable at all? (false = ADMIN_DELETE_PASSWORD is not configured) */
export function isDeletePasswordConfigured(): boolean {
  return expectedPassword().length > 0;
}

/**
 * Reads the delete password from the request — header only.
 *
 * The query-string form (`?pw=...`) was removed: nginx writes every request line
 * to its access log, so each use wrote the live admin password into a plaintext
 * file that is kept for months and copied around for debugging. A header is not
 * logged.
 */
export function getDeletePasswordFromRequest(request: Request): string {
  return request.headers.get("x-delete-password") || "";
}
