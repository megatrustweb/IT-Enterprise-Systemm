/**
 * Signed auto-login (SSO) links into the embedded Odoo backend.
 *
 * The Odoo `megatrust_sso` controller validates a token signed with the SAME
 * shared secret (WA_EMBED_SECRET == Odoo config param birdie.wa_embed_secret)
 * and establishes that user's Odoo session — so an agent lands inside Odoo
 * already logged in as themselves. Scheme (identical both sides):
 *
 *   sig = base64url( HMAC_SHA256(secret, `${login}.${exp}`) )
 *   /megatrust/sso?login=<login>&exp=<exp>&token=<sig>&redirect=<odooPath>
 */
import { createHmac } from "crypto";

const ODOO_URL = process.env.NEXT_PUBLIC_ODOO_URL || "https://odoo.appsanad.com";

function b64url(input: Buffer): string {
  return input.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function secret(): string | null {
  const s = process.env.WA_EMBED_SECRET?.trim();
  return s && s.length >= 24 ? s : null;
}

/**
 * Build a signed SSO URL that logs `login` into Odoo and lands on `odooPath`
 * (e.g. "/web#action=crm.crm_lead_action_pipeline"). Falls back to the plain
 * Odoo path (normal login) when the secret or login is missing.
 *
 * `lang` ("ar_001" / "en_US") opens Odoo in the language the system page is in:
 * the Odoo side switches that user's language to it before landing.
 */
export function buildOdooSsoUrl(
  login: string | null | undefined,
  odooPath: string,
  ttlSeconds = 6 * 60 * 60,
  lang?: OdooLang | null,
): string {
  const path = odooPath && odooPath.startsWith("/") ? odooPath : "/web";
  const s = secret();
  const l = String(login || "").trim().toLowerCase();
  if (!s || !l) return `${ODOO_URL}${path}`;
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = b64url(createHmac("sha256", s).update(`${l}.${exp}`).digest());
  const qs = new URLSearchParams({ login: l, exp: String(exp), token: sig, redirect: path });
  if (lang) qs.set("lang", lang);
  return `${ODOO_URL}/megatrust/sso?${qs.toString()}`;
}

export type OdooLang = "ar_001" | "en_US";

/** The system's page language ("ar" / "en") as an Odoo language code; anything else gives null. */
export function odooLangFor(pageLang: string | null | undefined): OdooLang | null {
  const v = String(pageLang || "").trim().toLowerCase();
  if (v === "ar") return "ar_001";
  if (v === "en") return "en_US";
  return null;
}
