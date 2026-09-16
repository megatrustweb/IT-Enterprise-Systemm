import { NextResponse, type NextRequest } from "next/server";

/**
 * Server-side authentication floor for the whole dashboard. Until now every
 * /dashboard/* page was gated only by client-side localStorage (editable in
 * devtools). This middleware verifies the SIGNED session cookie on the server and
 * redirects unauthenticated requests to /login — the real gate. Fine-grained
 * per-route authorization (RBAC paths) is enforced in the pages/APIs on top.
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

type VerifiedSession = { u?: string; exp?: number; t?: string; ar?: string };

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
    if (bytesToB64url(mac) !== provided) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as VerifiedSession;
    if (!payload?.u || typeof payload.exp !== "number") return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function middleware(req: NextRequest) {
  const secret = process.env.SESSION_SECRET?.trim();
  // Fail OPEN if the secret isn't available to the middleware runtime — never lock
  // the whole company out over a config/runtime issue; APIs still verify per-route.
  if (!secret || secret.length < 32) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  const session = await verify(token, secret);
  if (session) {
    // A read-only campaign monitor may use ONLY the desktop MegaChat inbox
    // (/dashboard/crm/omnichannel-inbox). Every other /dashboard/* route bounces
    // there, so it can never reach IT or any other module.
    if (
      String(session.t || "").toLowerCase() === "campaign_monitor" ||
      String(session.ar || "").toLowerCase() === "monitor"
    ) {
      const home = "/dashboard/crm/omnichannel-inbox";
      if (!req.nextUrl.pathname.startsWith(home)) {
        const m = req.nextUrl.clone();
        m.pathname = home;
        m.search = "";
        return NextResponse.redirect(m);
      }
    }
    return NextResponse.next();
  }

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
