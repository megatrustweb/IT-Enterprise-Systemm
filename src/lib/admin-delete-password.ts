/**
 * Delete-guard: any CRM delete must carry the admin delete password.
 * Configure via ADMIN_DELETE_PASSWORD; falls back to the system admin password.
 */
const ADMIN_DELETE_PASSWORD = process.env.ADMIN_DELETE_PASSWORD || "5608300";

export function verifyAdminDeletePassword(provided: string | null | undefined): boolean {
  const expected = ADMIN_DELETE_PASSWORD;
  const value = String(provided ?? "");
  return expected.length > 0 && value === expected;
}

/** Reads the delete password from the request (header or query). */
export function getDeletePasswordFromRequest(request: Request): string {
  const header = request.headers.get("x-delete-password");
  if (header) return header;
  try {
    return new URL(request.url).searchParams.get("pw") || "";
  } catch {
    return "";
  }
}
