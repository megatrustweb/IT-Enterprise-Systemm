import { NextResponse, type NextRequest } from "next/server";
import { isPublicApiPath, isCronApiPath } from "@/lib/api-public-routes";
import { isSessionRevoked, isSessionSignedOut } from "@/lib/session-revocation";

/**
 * Server-side authentication floor for the whole application — pages AND APIs.
 *
 * Two jobs:
 *
 *  1. /dashboard/*  — verify the signed session cookie before any page renders
 *     (these pages used to be gated only by client-side localStorage, editable in
 *     devtools).
 *
 *  2. /api/*        — DENY BY DEFAULT. Only the paths named in
 *     src/lib/api-public-routes.ts may be reached without a session; everything
 *     else answers 401 before the route runs. This exists because an external
 *     review found 44 unauthenticated API routes, including one that served real
 *     customer names and phone numbers to anyone on the internet. Those holes were
 *     all missing lines, and a matcher of "/dashboard/:path*" meant nothing caught
 *     them. Per-route authorization (admin-only, team-only, owner-only) still
 *     applies on top — this is the floor, not the ceiling.
 *
 * Runs on the Edge runtime, so it verifies the HMAC with Web Crypto (the same
 * scheme as src/lib/session.ts, which uses node:crypto).
 */
const SESSION_COOKIE = "ops_session";

function b64urlToBytes(s: string): Uint8Array {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = t.length % 4 ? "=".repeat(4 - (t.length % 4)) : "";
  const bin = atob(t + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
function bytesToB64url(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Constant-time compare of two equal-purpose strings (Edge has no timingSafeEqual). */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type VerifiedSession = { u?: string; exp?: number; t?: string; ar?: string; iat?: number; r?: string };

async function verify(token: string | undefined, secret: string): Promise<VerifiedSession | null> {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const provided = token.slice(dot + 1);
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
    // Constant-time: a plain !== leaks signature bytes by how long it takes to fail.
    if (!safeEqual(bytesToB64url(mac), provided)) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as VerifiedSession;
    if (!payload?.u || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const isApi = pathname.startsWith("/api/");
  const isCron = isApi && isCronApiPath(pathname);

  // An allow-listed API path carries its own authentication (a webhook signature,
  // the PBX token, the Odoo embed token) and is checked inside the route.
  if (isApi && isPublicApiPath(pathname)) return NextResponse.next();

  // The server's own cron jobs (campaign tick, Evolution monitor, CSAT scan) have
  // no session. They present x-cron-key instead, and are refused without it.
  if (isCron) {
    const provided = req.headers.get("x-cron-key") || "";
    const cronKey = (process.env.CRON_KEY || "").trim();
    if (provided && cronKey && safeEqual(provided, cronKey)) {
      return NextResponse.next();
    }
    // No/invalid key: fall through to the session check below. A cron route reached
    // with a session instead of the key is an ADMIN convenience (trigger a tick from
    // a signed-in browser) — enforced admin-only after verify(), see below. Finding
    // 18: without that gate, any signed-in agent could fire /whatsapp/campaign/process.
  }

  const secret = process.env.SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) {
    // FAIL CLOSED. This used to fail open "so a config problem could never lock the
    // company out" — which meant one missing env var silently published every API
    // and every dashboard page. A visible outage is recoverable; a silent one that
    // serves customer data is not. Verified before deploy: the middleware runtime
    // on this server DOES read SESSION_SECRET (an anonymous /dashboard request
    // redirects to /login), so this branch means genuine misconfiguration.
    if (isApi) {
      return NextResponse.json(
        { ok: false, error: "server_misconfigured", detail: "SESSION_SECRET is missing or too short" },
        { status: 503 },
      );
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?error=server_misconfigured";
    return NextResponse.redirect(url);
  }

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await verify(token, secret);

  if (!session) {
    // An API answers 401 as data — a redirect to an HTML login page would arrive at
    // fetch() as a confusing 200 and could be rendered as if it were a result.
    if (isApi) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  // A cron-only route reached WITHOUT the cron key (so: with a session) is the admin
  // convenience of triggering a tick from a signed-in browser — it is NOT something
  // any agent may fire. Finding 18: previously any session reaching here ran the job.
  if (isCron && String(session.r || "").toLowerCase() !== "admin") {
    return NextResponse.json(
      { ok: false, error: "forbidden", message: "الإجراء ده للأدمن فقط." },
      { status: 403 },
    );
  }

  // Started now so that, on a cache miss, its query runs alongside the suspension
  // check below instead of after it. It never rejects and fails open on its own.
  const signedOut = isSessionSignedOut(session.u, session.iat);

  // Suspended since this cookie was issued? The cookie lasts 30 days, so without
  // this an agent who was suspended today would keep working on the phone in their
  // pocket for up to a month — "Suspend" was only half a block. Answered from the
  // same column the login endpoint checks, cached for a minute, and fails open.
  if (await isSessionRevoked(session.u)) {
    const res = isApi
      ? NextResponse.json(
          {
            ok: false,
            error: "account_suspended",
            message: "الحساب موقوف. برجاء التواصل مع الإدارة.",
            messageAr: "الحساب موقوف. برجاء التواصل مع الإدارة.",
            messageEn: "This account is suspended. Please contact the management.",
          },
          { status: 403 },
        )
      : NextResponse.redirect(new URL("/login?error=account_suspended", req.url));
    // Drop the cookie as well, so the browser stops replaying a dead session.
    res.cookies.set({ name: SESSION_COOKIE, value: "", path: "/", maxAge: 0 });
    return res;
  }

  // Signed out everywhere since this cookie was issued? A manager changing the
  // password, or the team/role/brand/pages, stamps sessions_valid_after; an older
  // cookie still carries the old access, so it is refused and the agent signs in
  // again (login issues a fresh cookie). A separate check from the one above, so a
  // failure here can never weaken suspension. Same cache and fail-open rules.
  if (await signedOut) {
    const res = isApi
      ? NextResponse.json(
          {
            ok: false,
            error: "session_revoked",
            message: "اتعمل تسجيل خروج للحساب ده. سجّل دخول تاني.",
            messageAr: "اتعمل تسجيل خروج للحساب ده. سجّل دخول تاني.",
            messageEn: "This account was signed out. Please sign in again.",
          },
          { status: 401 },
        )
      : NextResponse.redirect(new URL("/login?error=session_revoked", req.url));
    res.cookies.set({ name: SESSION_COOKIE, value: "", path: "/", maxAge: 0 });
    return res;
  }

  // A read-only campaign monitor may use ONLY the desktop MegaChat inbox
  // (/dashboard/crm/omnichannel-inbox). Every other /dashboard/* route bounces
  // there, so it can never reach IT or any other module. (APIs enforce the same
  // limit per route, via isReadOnlyMonitor.)
  //
  // ONE named exception: Toqa (m_44077) may also reach the Campaigns launcher so
  // she can run the WhatsApp campaign herself instead of only watching it. This is
  // keyed to her username, not to the role — every other monitor account (e.g.
  // m_7002, the generic "Mega Chat Monitor") stays walled to the inbox exactly as
  // before. Her account row's allowed_paths (used by the client-side nav) must
  // carry this same path, or the shell bounces her back before she ever gets here.
  const CAMPAIGN_LAUNCH_EXCEPTIONS = new Set(["m_44077"]);
  if (
    !isApi &&
    (String(session.t || "").toLowerCase() === "campaign_monitor" ||
      String(session.ar || "").toLowerCase() === "monitor")
  ) {
    const home = "/dashboard/crm/omnichannel-inbox";
    // Their own account page is the one exception: it reads and writes only the
    // signed-in user's own row, so letting a monitor set a picture or change their
    // password opens nothing. Without this they are the only staff who would still
    // need IT to reset a password for them.
    const ownAccount = pathname.startsWith("/dashboard/account");
    const campaignsAllowed =
      CAMPAIGN_LAUNCH_EXCEPTIONS.has(String(session.u || "").toLowerCase()) &&
      pathname.startsWith("/dashboard/crm/campaigns");
    if (!ownAccount && !campaignsAllowed && !pathname.startsWith(home)) {
      const m = req.nextUrl.clone();
      m.pathname = home;
      m.search = "";
      return NextResponse.redirect(m);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/api/:path*"],
};
