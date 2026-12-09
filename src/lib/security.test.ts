/**
 * Basic security-invariant tests (plan item 13: "run basic security tests on the
 * security points before deploy"). Pure functions only — no network, DB or env
 * beyond a throwaway SESSION_SECRET — so this runs in a second in CI before a
 * deploy and fails loudly if a change quietly reopens one of the holes the audit
 * closed.
 *
 * Run: npm run test:security   (Node's built-in runner via tsx, same as the
 * existing test:birdie-route script — no test framework dependency).
 */
import { test } from "node:test";
import assert from "node:assert/strict";

// session.ts refuses to sign/verify without a real secret; set one before import.
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "s".repeat(48);

import { isPublicApiPath, isCronApiPath } from "@/lib/api-public-routes";
import {
  signSession,
  verifySession,
  isAdmin,
  canManageCallCenter,
  isReadOnlyMonitor,
  type SessionPayload,
} from "@/lib/session";
import { clientIp, hitRateLimit, isRateLimited, clearRateLimit } from "@/lib/rate-limit";

const sess = (p: Partial<SessionPayload>): SessionPayload => ({ u: "m_1", iat: 0, exp: 0, ...p });

test("deny-by-default: sensitive API paths are NOT public", () => {
  for (const p of [
    "/api/crm/leads",
    "/api/employees",
    "/api/whatsapp/inbox",
    "/api/dashboard/counters",
    "/api/vpn/provision",
    "/api/moderation/leads/bulk",
  ]) {
    assert.equal(isPublicApiPath(p), false, `${p} must require a session`);
  }
});

test("only the known login/webhook endpoints are public", () => {
  for (const p of [
    "/api/auth/session",
    "/api/version",
    "/api/whatsapp/cloud/webhook",
    "/api/calls/cdr",
    "/api/snapchat/webhook",
  ]) {
    assert.equal(isPublicApiPath(p), true, `${p} should be public`);
  }
  // A trailing slash must not slip past the exact-match list.
  assert.equal(isPublicApiPath("/api/version/"), true);
  // A made-up path is never public.
  assert.equal(isPublicApiPath("/api/secret-backdoor"), false);
});

test("cron paths are recognised and are never anonymously public", () => {
  assert.equal(isCronApiPath("/api/whatsapp/campaign/process"), true);
  assert.equal(isCronApiPath("/api/support/cron/tick"), true);
  assert.equal(isPublicApiPath("/api/whatsapp/campaign/process"), false);
  assert.equal(isCronApiPath("/api/employees"), false);
});

test("session: a forged or tampered token is rejected", () => {
  const tok = signSession({ u: "m_1", r: "admin" });
  assert.ok(tok, "a valid secret should produce a token");
  assert.ok(verifySession(tok), "a freshly signed token verifies");
  const [body, sig] = tok!.split(".");
  // Tamper the payload but keep the old signature.
  assert.equal(verifySession(`${body.slice(0, -2)}AA.${sig}`), null);
  // Wrong signature / garbage / missing.
  assert.equal(verifySession(`${body}.deadbeef`), null);
  assert.equal(verifySession("not.a.token"), null);
  assert.equal(verifySession(undefined), null);
});

test("session: lifetime is 5 days (owner decision 6 Dec)", () => {
  const p = verifySession(signSession({ u: "m_1" })!)!;
  assert.equal(p.exp - p.iat, 5 * 24 * 60 * 60);
});

test("role gates decide from the role, and reject null", () => {
  assert.equal(isAdmin(sess({ r: "admin" })), true);
  assert.equal(isAdmin(sess({ r: "employee" })), false);
  assert.equal(isAdmin(null), false);
  assert.equal(canManageCallCenter(sess({ ar: "manager" })), true);
  assert.equal(canManageCallCenter(sess({ r: "admin" })), true);
  assert.equal(canManageCallCenter(sess({ ar: "agent" })), false);
  assert.equal(isReadOnlyMonitor(sess({ ar: "monitor" })), true);
  assert.equal(isReadOnlyMonitor(sess({ ar: "agent" })), false);
});

test("clientIp prefers x-real-ip and is not forgeable via the left-most XFF", () => {
  const req = (h: Record<string, string>) => new Request("http://x", { headers: h });
  // x-real-ip (set by the trusted proxy) wins over anything the client sent.
  assert.equal(clientIp(req({ "x-real-ip": "9.9.9.9", "x-forwarded-for": "1.1.1.1, 2.2.2.2" })), "9.9.9.9");
  // Without it, fall back to the RIGHT-most XFF hop (the proxy), not the client's left-most.
  assert.equal(clientIp(req({ "x-forwarded-for": "1.1.1.1, 2.2.2.2" })), "2.2.2.2");
  assert.equal(clientIp(req({})), "unknown");
});

test("rate limiter blocks past the limit and clears on success", () => {
  const k = `test:${Date.now()}:${Math.round(Math.random() * 1e9)}`;
  for (let i = 0; i < 3; i += 1) assert.equal(hitRateLimit(k, 3, 60_000).allowed, true);
  assert.equal(hitRateLimit(k, 3, 60_000).allowed, false, "the 4th attempt exceeds a limit of 3");
  clearRateLimit(k);
  assert.equal(isRateLimited(k, 3).allowed, true, "a successful auth forgets prior failures");
});
