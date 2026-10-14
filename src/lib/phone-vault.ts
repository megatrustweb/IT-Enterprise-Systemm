/**
 * The phone vault — Phase 1 of the masked-customer-data design.
 *
 * A customer's number is stored ONCE, encrypted, and is referred to everywhere
 * else by a short opaque code. Nothing outside this module ever holds the
 * plaintext: callers pass a code around and only an admin-gated endpoint turns a
 * code back into a number.
 *
 * Three pieces make that workable:
 *
 *   ciphertext  AES-256-GCM under PHONE_VAULT_KEY. GCM (not CBC) so a tampered
 *               row fails to decrypt instead of decrypting to garbage.
 *   blind index HMAC-SHA256(PHONE_VAULT_PEPPER, phone). Deterministic, so an
 *               inbound call can find "the row for this number" without
 *               decrypting anything — and peppered, so the index itself can't be
 *               brute-forced from a stolen table (a bare hash of an 11-digit
 *               Egyptian mobile is enumerable in seconds).
 *   code        random, NOT derived from the number. A derived code would leak
 *               the number to anyone who can hash candidates.
 *
 * Losing PHONE_VAULT_KEY loses every stored number permanently; losing the
 * pepper breaks lookup (but not decryption). Both belong in a separate backup.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "crypto";

const TABLE = "customer_phone_vault";
const AUDIT_TABLE = "phone_vault_reveals";

/** Codes read aloud over the phone, so no 0/O or 1/I/L to confuse. */
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/**
 * 8 chars over a 31-char alphabet is ~852 billion codes. Six would have been
 * friendlier to read but collides about once per 20,000 customers (birthday
 * bound) — measured, not guessed — which turns every insert into a retry lottery
 * as the table grows. Eight makes a collision an event you will never see.
 */
const CODE_LENGTH = 8;

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function getKey(): Buffer | null {
  const raw = process.env.PHONE_VAULT_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  // Refuse a short key rather than silently padding it to 32 bytes.
  return key.length === 32 ? key : null;
}

function getPepper(): string | null {
  const p = process.env.PHONE_VAULT_PEPPER?.trim();
  return p && p.length >= 24 ? p : null;
}

export function isVaultConfigured(): boolean {
  return Boolean(getKey() && getPepper() && getSupabaseAdmin());
}

/**
 * Canonical form, so the same customer always lands on ONE row.
 *
 * Stripping punctuation is not enough: 01212332993 and +20 121 233 2993 are the
 * same person but differ as digit strings, which would give them two blind
 * indexes, two rows and two codes — and the agent two leads for one customer.
 * Egyptian numbers are therefore folded to their international form (2 0 1 …),
 * which is the one shape that cannot be confused with anything else. Numbers we
 * do not recognise are left as their digits rather than guessed at.
 */
export function normalizePhone(phone: string | null | undefined): string {
  const d = String(phone || "").replace(/\D/g, "");
  if (/^0020\d{10}$/.test(d)) return d.slice(2);      // 00 20 1x…  -> 201x…
  if (/^20\d{10}$/.test(d)) return d;                 // already 201x…
  if (/^0\d{10}$/.test(d)) return `20${d.slice(1)}`;  // 01x…       -> 201x…
  if (/^1\d{9}$/.test(d)) return `20${d}`;            // 1x…        -> 201x…
  return d;
}

/** Deterministic, peppered lookup key. Never stored alongside the pepper. */
export function blindIndex(phone: string): string | null {
  const pepper = getPepper();
  const p = normalizePhone(phone);
  if (!pepper || !p) return null;
  return createHmac("sha256", pepper).update(p).digest("hex");
}

function encrypt(phone: string): string | null {
  const key = getKey();
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(phone, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString("base64");
}

function decrypt(blob: string): string | null {
  const key = getKey();
  if (!key) return null;
  try {
    const buf = Buffer.from(blob, "base64");
    if (buf.length < 12 + 16 + 1) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    // Wrong key or a tampered row — treat as unreadable, never as a partial read.
    return null;
  }
}

function newCode(prefix: string): string {
  const bytes = randomBytes(CODE_LENGTH);
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  // Grouped in fours so an agent can read it back over the phone without losing
  // their place: QN-4K7M-P2XQ.
  return `${prefix}-${out.slice(0, 4)}-${out.slice(4)}`;
}

export type VaultRow = { code: string; created_at?: string; last_used_at?: string | null };

/**
 * The code for this number, creating one on first sight. Safe to call on every
 * inbound event: the blind index makes it idempotent.
 */
export async function codeForPhone(
  phone: string,
  opts: { prefix?: string } = {},
): Promise<{ code: string | null; error?: string }> {
  const db = getSupabaseAdmin();
  const p = normalizePhone(phone);
  const bi = blindIndex(p);
  const enc = p ? encrypt(p) : null;
  if (!db) return { code: null, error: "vault: supabase service role not configured" };
  if (!p) return { code: null, error: "vault: empty phone" };
  if (!bi || !enc) return { code: null, error: "vault: PHONE_VAULT_KEY/PEPPER not configured" };

  const { data: found } = await db.from(TABLE).select("code").eq("phone_bi", bi).maybeSingle();
  if (found?.code) return { code: found.code as string };

  const prefix = (opts.prefix || "QN").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "QN";
  // Retry only on a unique-violation: at 8 chars a code collides ~never, but
  // "never" is not a correctness argument.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = newCode(prefix);
    const { error } = await db.from(TABLE).insert({ code, phone_bi: bi, phone_enc: enc });
    if (!error) return { code };
    if (error.code === "23505") {
      // Either the code collided, or another request vaulted the same number first.
      const { data: race } = await db.from(TABLE).select("code").eq("phone_bi", bi).maybeSingle();
      if (race?.code) return { code: race.code as string };
      continue;
    }
    return { code: null, error: error.message };
  }
  return { code: null, error: "vault: could not allocate a unique code" };
}

/** The code for a number that is already vaulted, without creating one. */
export async function lookupCode(phone: string): Promise<string | null> {
  const db = getSupabaseAdmin();
  const bi = blindIndex(phone);
  if (!db || !bi) return null;
  const { data } = await db.from(TABLE).select("code").eq("phone_bi", bi).maybeSingle();
  return (data?.code as string) ?? null;
}

/**
 * The plaintext number behind a code. SERVER ONLY, and every call must be
 * justified — the whole design rests on this returning to almost nobody.
 */
export async function phoneForCode(code: string): Promise<string | null> {
  const db = getSupabaseAdmin();
  const c = String(code || "").trim().toUpperCase();
  if (!db || !c) return null;
  const { data } = await db.from(TABLE).select("phone_enc").eq("code", c).maybeSingle();
  if (!data?.phone_enc) return null;
  return decrypt(data.phone_enc as string);
}

/** Record that someone turned a code back into a number. Append-only. */
export async function auditReveal(opts: {
  code: string;
  username: string;
  reason?: string;
  ip?: string | null;
}): Promise<void> {
  const db = getSupabaseAdmin();
  if (!db) return;
  await db
    .from(AUDIT_TABLE)
    .insert({
      code: opts.code.toUpperCase(),
      username: opts.username,
      reason: opts.reason || null,
      ip: opts.ip || null,
    })
    .then(() => undefined, () => undefined);
}

/** Constant-time compare for shared-secret headers. */
export function secretsMatch(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
