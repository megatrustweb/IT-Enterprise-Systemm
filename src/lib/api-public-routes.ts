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
  // The analog gateway's call log, pushed by a cron on the same PBX over the
  // same CALL_WEBHOOK_TOKEN. POST verifies that token before reading anything.
  // The GET on this path serves the log to the dashboard and checks the session
  // itself, so listing it here opens the push, not the data.
  "/api/calls/gateway",
  // Meta WhatsApp Cloud API — GET is the hub verify handshake, POST is signed with
  // x-hub-signature-256 and the route rejects a bad signature before reading it.
  "/api/whatsapp/cloud/webhook",
  // The WhatsApp gateway posts customer replies here; the route checks its own
  // shared secret (isAuthorizedWebhook) before touching the body.
  "/api/whatsapp/inbound/webhook",
  // Evolution/Baileys — the container posts MESSAGES_UPSERT for a linked number.
  // It carries no session and no signature, so the route verifies the shared
  // EVOLUTION_WEBHOOK_TOKEN in the x-evolution-token header and refuses when the
  // secret is missing. Walled off until now, which is why a linked number went
  // silent the moment deny-by-default landed.
  "/api/whatsapp/evolution/webhook",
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

/**
 * Paths the server's OWN cron jobs call over 127.0.0.1:3000. They carry no session
 * — they authenticate with the x-cron-key header, which the middleware verifies
 * before letting the request through, and which the routes check again themselves.
 *
 * These are NOT public: without a valid key they are denied like everything else.
 */
const CRON_PATHS: readonly string[] = [
  // Sends the next paced batch of every running WhatsApp campaign. Runs every
  // minute; if it is blocked, campaign sending silently stops.
  "/api/whatsapp/campaign/process",
  // Evolution session watchdog, every minute.
  "/api/whatsapp/evolution/monitor",
  // Support CSAT survey scan, every ten minutes.
  "/api/support/csat/scan",
  // Ownership reconciliation sweep (real conversations with no row in
  // customer_owners at all — see sweepUnownedConversations), every ten minutes.
  "/api/admin/sweep-unowned-conversations",
  // Technical Support (MC-SUP-01), every minute: the 5 PM "No Answer" rule (it acts
  // once a day at the manager's hour) and handing out cases that waited while the
  // whole team was on break. /no-answer is the same rule alone, for a manual run.
  "/api/support/cron/tick",
  "/api/support/cron/no-answer",
];

/** Is this a cron-only path (reachable with a valid x-cron-key, never anonymously)? */
export function isCronApiPath(pathname: string): boolean {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return CRON_PATHS.includes(path);
}

/** Does this pathname reach the internet without a session? */
export function isPublicApiPath(pathname: string): boolean {
  // Normalise a trailing slash so "/api/version/" cannot slip past the list.
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (PUBLIC_EXACT.includes(path)) return true;
  return PUBLIC_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
}
