/**
 * Signed embed token — lets Odoo (or any trusted server that holds the shared
 * secret) hand a support agent a short-lived, phone-scoped link into ONE
 * customer's WhatsApp thread, with no system login required.
 *
 * The link is validated entirely from the signature: a caller cannot widen it to
 * another customer (the phone is signed) nor replay it forever (exp is signed).
 * The exact same HMAC scheme is reproduced in the Odoo `birdie_wa_thread` module
 * so both sides agree byte-for-byte:
 *
 *   message = `${phone}.${exp}`         // phone verbatim as it appears in the URL
 *   sig     = base64url( HMAC_SHA256(WA_EMBED_SECRET, message) )
 *   url     = /embed/wa-thread?phone=<phone>&exp=<exp>&t=<sig>
 */

import { createHmac, timingSafeEqual } from "crypto";

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function getSecret(): string | null {
  const secret = process.env.WA_EMBED_SECRET?.trim();
  // Refuse to validate on a weak/absent secret rather than accept forgeable links.
  if (!secret || secret.length < 24) return null;
  return secret;
}

export function isEmbedConfigured(): boolean {
  return getSecret() !== null;
}

/** Sign a phone-scoped token valid for `ttlSeconds` (default 6h). */
export function signEmbedToken(
  phone: string,
  ttlSeconds = 6 * 60 * 60,
): { phone: string; exp: number; t: string } | null {
  const secret = getSecret();
  if (!secret) return null;
  const p = String(phone || "").replace(/\D/g, "");
  if (!p) return null;
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const t = b64url(createHmac("sha256", secret).update(`${p}.${exp}`).digest());
  return { phone: p, exp, t };
}

/**
 * Verify a token. Returns the (digits-only) phone it authorises, or null when the
 * secret is missing, the signature is forged, or the token has expired.
 */
export function verifyEmbedToken(
  phone: string | null | undefined,
  exp: string | number | null | undefined,
  t: string | null | undefined,
): string | null {
  const secret = getSecret();
  if (!secret || !phone || !exp || !t) return null;

  const p = String(phone).replace(/\D/g, "");
  const expNum = Number(exp);
  if (!p || !Number.isFinite(expNum)) return null;
  if (expNum < Math.floor(Date.now() / 1000)) return null; // expired

  const expected = b64url(createHmac("sha256", secret).update(`${p}.${expNum}`).digest());
  const a = Buffer.from(String(t));
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return p;
}
