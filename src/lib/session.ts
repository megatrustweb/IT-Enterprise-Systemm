/**
 * Server-side session — a signed, httpOnly cookie the browser cannot forge.
 *
 * Until this existed, every API trusted identity straight off the query string:
 * `/api/whatsapp/inbox?all=1` returned every conversation in the system to anyone
 * who typed it. That is fine for cosmetic per-user views; it is NOT fine for the
 * Birdie Tech Support line, which must be genuinely private.
 *
 * The token is HMAC-SHA256 signed with SESSION_SECRET. It carries only the identity
 * facts the APIs need (username, role, team, brand) — no password material — and
 * anything privacy-critical MUST be decided from this, never from a request param.
 */

import { createHmac, timingSafeEqual, randomUUID } from "crypto";
import type { NextRequest } from "next/server";
import { isSupportTeam } from "@/lib/whatsapp-support";

export const SESSION_COOKIE = "ops_session";

/**
 * 5 days (owner's decision, 6 Dec). It was 30 days because the call-center + Mega
 * Chat agents work on their own devices all day and the old 12h token logged them
 * out mid-shift — but a month-long cookie on a personal phone is a large window if
 * it is lost or shared, so the owner shortened it to 5 days: long enough to cover a
 * work week without a mid-shift re-login, short enough that a stray cookie dies on
 * its own. Suspension and password-change still retire a cookie sooner
 * (session-revocation.ts); sensitive actions are still gated per-route.
 */
const MAX_AGE_SECONDS = 5 * 24 * 60 * 60;

export type SessionPayload = {
  /** username, e.g. "m_518" */
  u: string;
  /** display name */
  n?: string;
  /** login role from the employees table: admin | it_staff | employee */
  r?: string;
  /** call_center_agents.team: call_center | moderation | birdie_support */
  t?: string;
  /** call_center_agents.brand */
  b?: string;
  /** call_center_agents.role: agent | supervisor | manager */
  ar?: string;
  /** issued-at (epoch seconds) */
  iat: number;
  /** expiry (epoch seconds) */
  exp: number;
  /** token id — lets us revoke a specific session later if needed */
  jti?: string;
};

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64urlDecode(input: string): Buffer {
  const pad = input.length % 4 === 0 ? "" : "=".repeat(4 - (input.length % 4));
  return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

function getSecret(): string | null {
  const secret = process.env.SESSION_SECRET?.trim();
  // Refuse to run on a weak/absent secret rather than issue forgeable tokens.
  if (!secret || secret.length < 32) return null;
  return secret;
}

export function isSessionConfigured(): boolean {
  return getSecret() !== null;
}

function sign(data: string, secret: string): string {
  return b64url(createHmac("sha256", secret).update(data).digest());
}

/** Build a signed token. Returns null if SESSION_SECRET is missing/too short. */
export function signSession(payload: Omit<SessionPayload, "iat" | "exp" | "jti">): string | null {
  const secret = getSecret();
  if (!secret) return null;

  const now = Math.floor(Date.now() / 1000);
  const full: SessionPayload = {
    ...payload,
    iat: now,
    exp: now + MAX_AGE_SECONDS,
    jti: randomUUID(),
  };

  const body = b64url(JSON.stringify(full));
  return `${body}.${sign(body, secret)}`;
}

/** Verify a token and return its payload, or null if absent/forged/expired. */
export function verifySession(token: string | undefined | null): SessionPayload | null {
  const secret = getSecret();
  if (!secret || !token) return null;

  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;

  const body = token.slice(0, dot);
  const provided = token.slice(dot + 1);
  const expected = sign(body, secret);

  // Constant-time compare — a length-sensitive === leaks signature bytes by timing.
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(b64urlDecode(body).toString("utf8")) as SessionPayload;
    if (!payload?.u || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Read the verified session off an incoming request (null when not signed in). */
export function readSession(request: NextRequest): SessionPayload | null {
  return verifySession(request.cookies.get(SESSION_COOKIE)?.value);
}

/**
 * Is this caller the system administrator (owner)? The login role on the
 * employees table — `r` — is "admin" only for the owner/IT-admin identity.
 * Infrastructure actions (disconnect/redirect a WhatsApp line, attach a proxy,
 * provision a VPN peer) must ask THIS about a verified session, never trust a
 * request parameter or merely "is signed in".
 */
export function isAdmin(session: SessionPayload | null): boolean {
  if (!session) return false;
  return String(session.r || "").toLowerCase() === "admin";
}

/**
 * May this caller read the Birdie Tech Support line? The single source of truth
 * for that decision — every route that can surface support content must ask this,
 * and must ask it about a VERIFIED session, never about a request parameter.
 *
 * Two identities qualify: a member of the support team, and the system owner who
 * administers it. The call-center manager deliberately does not.
 */
export function canReadSupport(session: SessionPayload | null): boolean {
  if (!session) return false;
  if (isSupportTeam(session.t)) return true;
  return String(session.r || "").toLowerCase() === "admin";
}

/**
 * May this caller manage the whole Call Center (the manager dashboard, agent
 * pause/activate, ownership reassignment)? True for an agent whose
 * call_center_agents.role is "manager", or the system admin.
 */
export function canManageCallCenter(session: SessionPayload | null): boolean {
  if (!session) return false;
  if (String(session.ar || "").toLowerCase() === "manager") return true;
  return String(session.r || "").toLowerCase() === "admin";
}

/**
 * May this session open the Moderation WhatsApp Lines page (add the backup lines
 * and link them)? Reem Youssif and Dr. Nessren run it; the system admin also
 * qualifies. Deliberately narrow — this page provisions real WhatsApp numbers and
 * pulls their history, so no broad call-centre-manager grant. Identity is the
 * signed session only.
 */
export function canManageModerationLines(session: SessionPayload | null): boolean {
  if (!session?.u) return false;
  if (isAdmin(session)) return true;
  const u = String(session.u).toLowerCase();
  return u === "reem.youssif" || u === "dr.nessren";
}

/**
 * A read-only "campaign monitor" (e.g. Marketing following a campaign): may VIEW
 * the sales + moderation inbox but must NOT send, reply, or mutate anything. Send/
 * mutation routes call this to reject such callers.
 */
export function isReadOnlyMonitor(session: SessionPayload | null): boolean {
  if (!session) return false;
  return (
    String(session.ar || "").toLowerCase() === "monitor" ||
    String(session.t || "").toLowerCase() === "campaign_monitor"
  );
}

/** Cookie options for Set-Cookie. httpOnly keeps it out of reach of page scripts. */
export function sessionCookieOptions(secure: boolean) {
  return {
    name: SESSION_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  };
}
