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
