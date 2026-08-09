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

async function verify(token: string | undefined, secret: string): Promise<boolean> {
  if (!token) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return false;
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
    if (bytesToB64url(mac) !== provided) return false;
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))) as { u?: string; exp?: number };
    if (!payload?.u || typeof payload.exp !== "number") return false;
    if (payload.exp < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function middleware(req: NextRequest) {
  const secret = process.env.SESSION_SECRET?.trim();
  // Fail OPEN if the secret isn't available to the middleware runtime — never lock
  // the whole company out over a config/runtime issue; APIs still verify per-route.
  if (!secret || secret.length < 32) return NextResponse.next();

  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (await verify(token, secret)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
