/**
 * Does a verified session still belong to someone who may sign in?
 *
 * The session cookie lasts 30 days, because the call-center and MegaChat agents
 * work a full shift on their own phones and a 12-hour token logged them out
 * mid-shift. The cost of that was real: suspending an agent blocked the LOGIN but
 * left the cookie already on their phone working for up to a month. "Suspend" was
 * only half a block.
 *
 * So the floor also asks, on every request, whether the account is still allowed —
 * answered from `call_center_agents.status`, the same column the login endpoint
 * checks, so there is one definition of suspended and not two.
 *
 * Runs in the Edge middleware, which rules out the Supabase SDK: plain fetch only.
 *
 * Two deliberate properties:
 *
 *  - **Cached for a minute.** One small query per process per minute, not one per
 *    request. A suspension therefore takes effect within 60 seconds, which is the
 *    right trade for not putting a database call in front of every page load.
 *  - **Fails open, and keeps the last good answer.** If Supabase is slow or down,
 *    the request proceeds. This check removes access that was already granted; it
 *    is not what decides whether the cookie is genuine (the HMAC does that). A
 *    network blip must not log the whole company out.
 */
const TTL_MS = 60_000;
const QUERY_TIMEOUT_MS = 1_200;

let cache: { at: number; blocked: Set<string> } | null = null;
let inFlight: Promise<Set<string> | null> | null = null;

async function loadBlocked(): Promise<Set<string> | null> {
  const base = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) return null;

  const url =
    `${base}/rest/v1/call_center_agents` +
    `?select=username&status=in.(paused,inactive)`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return cache?.blocked ?? null;
    const rows = (await res.json()) as Array<{ username?: string | null }>;
    const blocked = new Set(
      rows.map((row) => String(row?.username || "").trim().toLowerCase()).filter(Boolean),
    );
    cache = { at: Date.now(), blocked };
    return blocked;
  } catch {
    // Timeout, DNS, Supabase restarting — keep serving with the last known list.
    return cache?.blocked ?? null;
  } finally {
    clearTimeout(timer);
  }
}

function blockedUsers(): Promise<Set<string> | null> {
  const fresh = cache && Date.now() - cache.at < TTL_MS;
  if (fresh) return Promise.resolve(cache!.blocked);
  // Collapse concurrent misses into one query — a reload sends dozens of requests
  // at once and they would otherwise each open their own.
  if (!inFlight) {
    inFlight = loadBlocked().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

/** Has this account been suspended since its cookie was issued? */
export async function isSessionRevoked(username: string | undefined): Promise<boolean> {
  const name = String(username || "").trim().toLowerCase();
  if (!name) return false;
  const blocked = await blockedUsers();
  if (!blocked) return false; // unknown — fail open, see above
  return blocked.has(name);
}

/*
 * "Sign this agent out everywhere."
 *
 * A manager changing an agent's password, or what the account may do (team, role,
 * brand, pages), stamps call_center_agents.sessions_valid_after. A cookie issued
 * before that moment is refused, so the agent signs in again — with the new
 * password, and with a cookie that carries the new claims.
 *
 * Deliberately a SEPARATE lookup with its own cache, not a second column on the
 * suspension query above: if this one fails — the column not migrated yet, a bad
 * value, Supabase slow — only this check degrades. Suspension keeps working exactly
 * as before. Same trade-offs as above: cached for a minute, fails open, keeps the
 * last good answer. One difference: a failure is cached too (for a minute), because
 * a missing column fails on every query and retrying on every request would put a
 * database call in front of every page load.
 */
const SIGNOUT_TTL_MS = 60_000;
/**
 * A stamp later than now + this is ignored until the clock reaches it. Real stamps are
 * written from the same Node clock that issues the cookie's iat, so they are always in
 * the past when read; a future one is a bad value, and honouring it early would refuse
 * every fresh login (iat < stamp) until that moment — a sign-in loop.
 */
const SIGNOUT_FUTURE_SKEW_MS = 2_000;

let signoutCache: { at: number; validAfter: Map<string, number> } | null = null;
let signoutInFlight: Promise<Map<string, number> | null> | null = null;

async function loadSignedOut(): Promise<Map<string, number> | null> {
  const base = (process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) return null;

  const url =
    `${base}/rest/v1/call_center_agents` +
    `?select=username,sessions_valid_after&sessions_valid_after=not.is.null`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUERY_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { apikey: key, authorization: `Bearer ${key}`, accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const rows = (await res.json()) as Array<{ username?: string | null; sessions_valid_after?: string | null }>;
    const validAfter = new Map<string, number>();
    for (const row of Array.isArray(rows) ? rows : []) {
      const name = String(row?.username || "").trim().toLowerCase();
      const at = Date.parse(String(row?.sessions_valid_after || ""));
      if (name && Number.isFinite(at)) validAfter.set(name, at);
    }
    signoutCache = { at: Date.now(), validAfter };
    return validAfter;
  } catch {
    const last = signoutCache?.validAfter ?? null;
    signoutCache = { at: Date.now(), validAfter: last ?? new Map<string, number>() };
    return last;
  } finally {
    clearTimeout(timer);
  }
}

function signedOutUsers(): Promise<Map<string, number> | null> {
  const fresh = signoutCache && Date.now() - signoutCache.at < SIGNOUT_TTL_MS;
  if (fresh) return Promise.resolve(signoutCache!.validAfter);
  if (!signoutInFlight) {
    signoutInFlight = loadSignedOut().finally(() => {
      signoutInFlight = null;
    });
  }
  return signoutInFlight;
}

/**
 * Was this cookie issued before the account was signed out everywhere?
 * `issuedAt` is the cookie's `iat`, in epoch SECONDS (lib/session.ts). Never throws.
 */
export async function isSessionSignedOut(
  username: string | undefined,
  issuedAt: number | undefined,
): Promise<boolean> {
  try {
    const name = String(username || "").trim().toLowerCase();
    if (!name || typeof issuedAt !== "number" || !Number.isFinite(issuedAt)) return false;
    const validAfter = await signedOutUsers();
    const after = validAfter?.get(name);
    if (after === undefined) return false; // unknown or never signed out — fail open
    if (after > Date.now() + SIGNOUT_FUTURE_SKEW_MS) return false; // not yet: see SIGNOUT_FUTURE_SKEW_MS
    // iat has whole-second resolution: compare at that resolution, so the agent
    // signing straight back in during the same second is not refused.
    return issuedAt < Math.floor(after / 1000);
  } catch {
    return false;
  }
}
