/**
 * The ONLY /api paths reachable without a signed session.
 *
 * `src/middleware.ts` denies everything else under /api by default. That order
 * matters: an external review found 44 API routes open to the internet — among
 * them GET /api/crm/leads, which served real customer names and phone numbers to
 * anyone who typed the URL. Every one of those holes was a MISSING line, not a
 * wrong one, so per-file checks can never be trusted on their own: forgetting one
 * publishes an endpoint silently. Deny-by-default inverts that — forgetting a line
 * now breaks a feature loudly instead of leaking data quietly.
 *
 * Each entry below names its caller and the authentication it carries INSTEAD of a
 * session. An entry with neither does not belong here.
 */

/** Exact paths (no trailing segments). */
const PUBLIC_EXACT: readonly string[] = [
  // The login endpoint itself: POST verifies credentials, GET reports who you are,
  // DELETE signs out. It cannot require a session — it is what issues one.
  "/api/auth/session",
  // Build id / health only. No data, no parameters. Used by the deploy health poll.
  "/api/version",
  // Office PBX (10.10.2.11) — posts the live-call snapshot and the CDR batch over
  // Tailscale with no browser involved. Both verify the shared CALL_WEBHOOK_TOKEN.
  "/api/calls/events",
  "/api/calls/cdr",
  "/api/calls/incoming",
  // Meta WhatsApp Cloud API — GET is the hub verify handshake, POST is signed with
  // x-hub-signature-256 and the route rejects a bad signature before reading it.
  "/api/whatsapp/cloud/webhook",
  // The WhatsApp gateway posts customer replies here; the route checks its own
  // shared secret (isAuthorizedWebhook) before touching the body.
  "/api/whatsapp/inbound/webhook",
  // Snapchat Lead Ads — each form delivery is HMAC-signed and verified in
  // handleSnapWebhook.
  "/api/snapchat/webhook",
  // The Odoo WhatsApp panel. Odoo renders it in an iframe and never carries a
  // system session, so a signed, expiring token scoped to ONE phone number is the
  // access decision (verifyEmbedToken). Both routes refuse without it.
  "/api/whatsapp/embed/thread",
  "/api/whatsapp/embed/send",
];

/**
 * Prefixes, for routes with dynamic segments. Deliberately empty: a prefix opens
 * every path beneath it, including ones added later by someone who never read this
 * file. Add one only when a dynamic segment makes an exact path impossible, and
 * say which caller needs it.
 */
const PUBLIC_PREFIXES: readonly string[] = [];

/** Does this pathname reach the internet without a session? */
export function isPublicApiPath(pathname: string): boolean {
  // Normalise a trailing slash so "/api/version/" cannot slip past the list.
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (PUBLIC_EXACT.includes(path)) return true;
  return PUBLIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}
