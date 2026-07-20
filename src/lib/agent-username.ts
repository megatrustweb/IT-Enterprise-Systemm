/**
 * Shared username derivation for call-center agents.
 * Mirrors the existing logic in the Employees page so the whole system
 * produces the SAME username from an employee's Gmail:
 *   megatrust2030@gmail.com  ->  m_2030
 */

export const DEFAULT_AGENT_PASSWORD = "megatrust2026";

/** Extract `m_<digits>` from any "megatrust<digits>" email. */
export function deriveUsernameFromEmail(email: string | null | undefined): string {
  const value = String(email || "");
  const match = value.match(/megatrust[\W_]*(\d+)/i);
  if (match?.[1]) return `m_${match[1]}`;

  // Fallback: any digits in the local part -> m_<digits>
  const localPart = value.split("@")[0] || "";
  const digits = localPart.match(/\d+/)?.[0];
  if (digits) return `m_${digits}`;

  return "";
}

export function normalizeAgentUsername(username: string | null | undefined): string {
  return String(username || "").trim().toLowerCase();
}
