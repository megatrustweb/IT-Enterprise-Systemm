/**
 * The registry of official Cloud-API numbers (max a handful), stored as a small
 * JSON file in the app data dir — same pattern as the warm-up store. No DB
 * migration needed; the numbers page reads/writes this through its API route.
 *
 * Each number maps a Meta Phone Number ID to a product brand + country, so the
 * webhook can fan inbound out by phone_number_id and the sender can pick the
 * right number for a brand.
 */

import { promises as fs, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { setListMembership, withFileLock } from "@/lib/data-list-writer";

export type CloudNumberBrand = "sanad" | "birdie" | "melsya" | "uae";
export type CloudNumberCountry = "EG" | "SA" | "AE";

export type CloudNumber = {
  /** Stable internal key, stored on each message (raw_payload.instance) for stickiness. */
  key: string;
  /** Meta Phone Number ID (the routing id for sends + inbound). */
  phone_number_id: string;
  /** WhatsApp Business Account id (informational / grouping). */
  waba_id: string;
  /** Human-readable +number for display. */
  display_number: string;
  country: CloudNumberCountry;
  brand: CloudNumberBrand;
  label: string;
  active: boolean;
  /**
   * OPTIONAL explicit distribution list: usernames that leads on THIS number are
   * auto-assigned to (round-robin), overriding the brand-based default. Lets a number
   * be handled by a hand-picked set of agents across brands (e.g. Melysa → منة + a few
   * Birdie girls). Omitted → fall back to brand-scoped distribution.
   */
  distribute_to?: string[];
  /**
   * Keep this number OUT of the cold-outbound rotation: it still receives, and an
   * agent still replies on it to anyone who wrote to it (sticky), but it is never
   * picked for a customer who has not written yet.
   *
   * Why this exists: a number joins its brand's pool the moment it is added, and
   * resolveCloudSendNumber hands a customer with no history to pool[hash % len].
   * Adding one number therefore moves a share of every campaign and every
   * agent-initiated first message onto it silently. For a line that was just
   * migrated — unproven quality rating, display name not yet approved — that is a
   * way to get it limited before it has done any work.
   */
  replies_only?: boolean;
  /**
   * A token that belongs to THIS number's business, used instead of
   * WHATSAPP_CLOUD_ACCESS_TOKEN when talking to Meta about it.
   *
   * The module header promises "one token can drive every number in the
   * business" — true, and the trap is in the last four words. These numbers are
   * spread over more than one Meta business, and a System-User token is scoped
   * to the business that issued it. The shared token therefore sees birdie_sa
   * and gets "Object does not exist, cannot be loaded due to missing
   * permissions" for the others: sending fails and the admin screen shows a
   * connection error for a number that is perfectly healthy.
   *
   * Optional on purpose. A number without one keeps using the shared token, so
   * adding this field changes nothing for the numbers that already work.
   */
  access_token?: string;
};

const DATA_DIR = path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "cloud-numbers.json");

/**
 * Is there an ACTIVE cloud number for this brand? Synchronous, on purpose.
 *
 * providerForBrand() decides which backend a send uses and is called from
 * everywhere, synchronously. Making it async to answer this one question would
 * ripple through every caller, so the file is read with the sync API and cached
 * against its mtime — it is a few hundred bytes and changes when someone edits
 * a number, which is roughly never.
 */
let brandCache: { mtime: number; at: number; brands: Set<string> } | null = null;

export function hasCloudNumberForBrand(brand: string): boolean {
  const want = String(brand || "").trim().toLowerCase();
  if (!want) return false;
  try {
    const stat = statSync(FILE);
    if (!brandCache || brandCache.mtime !== stat.mtimeMs || Date.now() - brandCache.at > 10_000) {
      const raw = JSON.parse(readFileSync(FILE, "utf8"));
      const brands = new Set<string>(
        (Array.isArray(raw) ? raw : [])
          .filter((n: CloudNumber) => n && n.active !== false && n.phone_number_id)
          .map((n: CloudNumber) => String(n.brand || "").trim().toLowerCase()),
      );
      brandCache = { mtime: stat.mtimeMs, at: Date.now(), brands };
    }
    return brandCache.brands.has(want);
  } catch {
    // No file, unreadable, or malformed: behave exactly as before this existed.
    return false;
  }
}

async function readAll(): Promise<CloudNumber[]> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
    return Array.isArray(raw) ? (raw as CloudNumber[]) : [];
  } catch {
    return [];
  }
}

async function writeAll(list: CloudNumber[]): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(list, null, 2), "utf8");
}

export async function listCloudNumbers(): Promise<CloudNumber[]> {
  return readAll();
}

export async function getCloudNumberByPhoneNumberId(phoneNumberId: string): Promise<CloudNumber | null> {
  const list = await readAll();
  return list.find((n) => n.phone_number_id === String(phoneNumberId)) || null;
}

export async function getCloudNumberByKey(key: string): Promise<CloudNumber | null> {
  const list = await readAll();
  return list.find((n) => n.key === key) || null;
}

/** Insert or update a number, keyed by `key` (or phone_number_id if key is new). */
export async function upsertCloudNumber(input: CloudNumber): Promise<{ ok: boolean; error?: string }> {
  if (!input.phone_number_id?.trim()) return { ok: false, error: "phone_number_id required" };
  // The same lock as the Agents page's list writer (setCloudLineAgent below), so the
  // two read-modify-writes of this file can never interleave and undo each other.
  return withFileLock(FILE, () => upsertCloudNumberLocked(input));
}

async function upsertCloudNumberLocked(input: CloudNumber): Promise<{ ok: boolean; error?: string }> {
  const list = await readAll();
  const key = input.key?.trim() || `${input.country.toLowerCase()}_${input.phone_number_id.slice(-4)}`;
  const clean: CloudNumber = {
    key,
    phone_number_id: input.phone_number_id.trim(),
    waba_id: (input.waba_id || "").trim(),
    display_number: (input.display_number || "").replace(/[^\d+]/g, ""),
    country: input.country,
    brand: input.brand,
    label: (input.label || "").trim(),
    active: input.active !== false,
    ...(Array.isArray(input.distribute_to) && input.distribute_to.length
      ? { distribute_to: input.distribute_to.map((u) => String(u).toLowerCase()) }
      : {}),
    // Only written when the caller actually said something about it, so an update
    // that does not mention the flag leaves it as it was (the merge below spreads
    // this over the stored row) rather than silently clearing it.
    ...(typeof input.replies_only === "boolean" ? { replies_only: input.replies_only } : {}),
    // Same rule as replies_only: only written when the caller said something, so
    // an edit that does not mention the token cannot silently erase it.
    ...(typeof input.access_token === "string"
      ? { access_token: input.access_token.trim() }
      : {}),
  };
  const idx = list.findIndex((n) => n.key === key || n.phone_number_id === clean.phone_number_id);
  if (idx >= 0) list[idx] = { ...list[idx], ...clean };
  else list.push(clean);
  await writeAll(list);
  return { ok: true };
}

export async function deleteCloudNumber(key: string): Promise<void> {
  await withFileLock(FILE, async () => {
    const list = await readAll();
    await writeAll(list.filter((n) => n.key !== key));
  });
}

export async function setCloudNumberActive(key: string, active: boolean): Promise<void> {
  await withFileLock(FILE, async () => {
    const list = await readAll();
    const idx = list.findIndex((n) => n.key === key);
    if (idx >= 0) {
      list[idx].active = active;
      await writeAll(list);
    }
  });
}

/**
 * Put one agent on, or take them off, ONE number's distribute_to list (the
 * manager's Agents page). Unlike writeAll above this is atomic and backed up,
 * touches nothing but that list, and refuses a number with no list (brand-wide)
 * or removing its last agent — see lib/data-list-writer.ts. It takes the same file
 * lock as upsert/delete/setActive above, so neither can undo the other. Never logs
 * the file: it holds the per-number access tokens.
 */
export async function setCloudLineAgent(key: string, username: string, on: boolean) {
  const result = await setListMembership({ file: FILE, backupName: "cloud-numbers", key, username, on });
  if (result.ok && result.changed) brandCache = null;
  return result;
}

/**
 * Active numbers that can send for a brand. Melsya uses its OWN number(s) when it has
 * any; only if none are registered does it fall back to riding the Birdie/Saudi pool
 * (backward-compatible with the period before Melsya had a dedicated number).
 */
export function poolForBrand(list: CloudNumber[], brand?: string | null): CloudNumber[] {
  const b = String(brand || "").toLowerCase();
  const active = list.filter((n) => n.active);
  if (!b) return active; // no brand -> any active number
  if (b === "melsya") {
    const own = active.filter((n) => n.brand === "melsya");
    return own.length ? own : active.filter((n) => n.brand === "birdie");
  }
  return active.filter((n) => n.brand === b);
}

/** Stable per-customer hash so each customer sticks to ONE of the pool's numbers. */
function hashPhone(phone: string): number {
  const s = String(phone || "").replace(/\D/g, "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1_000_000_007;
  return Math.abs(h);
}

/** Which of OUR number keys did this customer last talk to (so replies stay consistent)? */
async function stickyKey(customerPhone: string, pool: CloudNumber[]): Promise<CloudNumber | null> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const digits = String(customerPhone || "").replace(/\D/g, "");
  if (!url || !key || !digits || !pool.length) return null;
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await supabase
      .from("whatsapp_messages")
      .select("raw_payload, created_at")
      .eq("customer_phone", digits)
      .not("raw_payload->>instance", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const inst = (data?.raw_payload as { instance?: string } | null)?.instance;
    return pool.find((n) => n.key === inst) || null;
  } catch {
    return null;
  }
}

/**
 * Pick which Cloud number to send from for a brand:
 *  1) the number this customer already talks to (sticky),
 *  2) otherwise their stable hash-assigned number (even distribution),
 *  3) otherwise the first active number in the pool.
 * Returns null if the brand has no active number.
 */
export async function resolveCloudSendNumber(
  brand?: string | null,
  customerPhone?: string | null,
): Promise<CloudNumber | null> {
  const list = await readAll();
  const pool = poolForBrand(list, brand);
  if (!pool.length) return null;

  // Sticky is checked against the WHOLE pool: a replies-only number must still be
  // the one an agent answers on when the customer wrote to it.
  if (customerPhone) {
    const sticky = await stickyKey(customerPhone, pool);
    if (sticky) return sticky;
  }

  // Cold outbound picks only from numbers that accept it. If every number in the
  // pool is replies-only the whole pool is used rather than failing the send —
  // refusing to send would be a worse outcome than using an unpreferred number.
  const coldPool = pool.filter((n) => !n.replies_only);
  const usable = coldPool.length ? coldPool : pool;

  if (customerPhone) return usable[hashPhone(customerPhone) % usable.length];
  return usable[0];
}


/**
 * The token to use when talking to Meta about this phone number: the number's
 * own, or null to fall back to the shared one. Never throws — a lookup failure
 * must degrade to the shared token, not stop a send.
 */
export async function tokenForPhoneNumberId(phoneNumberId: string): Promise<string | null> {
  try {
    const n = await getCloudNumberByPhoneNumberId(String(phoneNumberId || "").trim());
    const t = (n?.access_token || "").trim();
    return t || null;
  } catch {
    return null;
  }
}

/** The same, for the calls that are addressed to a WABA rather than a number. */
export async function tokenForWabaId(wabaId: string): Promise<string | null> {
  try {
    const want = String(wabaId || "").trim();
    if (!want) return null;
    const list = await readAll();
    const hit = list.find((n) => n.waba_id === want && (n.access_token || "").trim());
    return (hit?.access_token || "").trim() || null;
  } catch {
    return null;
  }
}
