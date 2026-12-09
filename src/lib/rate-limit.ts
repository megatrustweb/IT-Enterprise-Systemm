/**
 * A small in-process rate limiter for credential endpoints.
 *
 * The login endpoint had no limit at all: an attacker could try passwords as fast
 * as the network allowed, which turns any short or reused staff password into a
 * matter of minutes. Same for the delete-password check, which answers
 * true/false about a secret.
 *
 * Deliberately in-memory: the app runs as a single pm2 process on one server, so a
 * Map is accurate here and adds no dependency or failure mode. If the app is ever
 * scaled to several instances this must move to Supabase or Redis, because each
 * instance would then keep its own count and the real limit would multiply.
 */
type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

/** Drop expired buckets so a long-running process cannot grow without bound. */
function sweep(now: number) {
  if (buckets.size < 5000) return;
  for (const [key, bucket] of buckets) if (bucket.resetAt <= now) buckets.delete(key);
}

export type RateLimitResult = {
  allowed: boolean;
  /** Attempts left in this window (0 once blocked). */
  remaining: number;
  /** Seconds until the window resets — what to put in Retry-After. */
  retryAfter: number;
};

/**
 * Count one attempt against `key`. Call it on FAILURE only, so a working user is
 * never throttled; call `clearRateLimit` on success to forget earlier failures.
 */
export function hitRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  sweep(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfter: 0 };
  }

  existing.count += 1;
  const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  if (existing.count > limit) return { allowed: false, remaining: 0, retryAfter };
  return { allowed: true, remaining: limit - existing.count, retryAfter };
}

/** Is `key` currently blocked? (a read — does not count an attempt) */
export function isRateLimited(key: string, limit: number): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) return { allowed: true, remaining: limit, retryAfter: 0 };
  const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
  if (existing.count > limit) return { allowed: false, remaining: 0, retryAfter };
  return { allowed: true, remaining: Math.max(0, limit - existing.count), retryAfter };
}

/** Forget the failures for `key` — call after a successful authentication. */
export function clearRateLimit(key: string) {
  buckets.delete(key);
}

/**
 * The caller's IP as the TRUSTED proxy reports it — used for throttling, never for
 * an access decision.
 *
 * Finding 18: this used to take the LEFT-most x-forwarded-for entry, which is
 * whatever the client sent ("client, proxy…"). An attacker could rotate that header
 * on every request and never meet the per-IP login throttle. nginx-proxy-manager
 * OVERWRITES x-real-ip with the real connecting address on each request, so it is
 * not forgeable — prefer it. Only if it is absent do we fall back to x-forwarded-for,
 * and then to its RIGHT-most entry (the hop the trusted proxy appended), not the
 * client-supplied left-most one.
 */
export function clientIp(request: Request): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return "unknown";
}
