import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getWarmupInfo, type WarmupInfo } from "@/lib/whatsapp-warmup";

/**
 * Anti-ban rate limiting for WhatsApp sends (per instance/brand).
 * Counts REAL outbound messages from Supabase (survives restarts) instead of
 * an in-memory counter. Warm-up (next step) will scale `maxPerDay` by number age.
 */

export type RateLimitConfig = {
  minDelayMs: number;
  maxDelayMs: number;
  maxPerHour: number;
  maxPerDay: number;
};

// Conservative defaults. Per-instance overrides can be added later.
export const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  minDelayMs: 8_000,
  maxDelayMs: 25_000,
  maxPerHour: 40,
  maxPerDay: 250,
};

const PER_INSTANCE: Record<string, Partial<RateLimitConfig>> = {
  // e.g. sanad: { maxPerDay: 300 }
};

export function getRateLimitConfig(instance: string): RateLimitConfig {
  return { ...DEFAULT_RATE_LIMIT, ...(PER_INSTANCE[instance] || {}) };
}

/** Random human-like gap between two bulk messages. */
export function randomSendDelayMs(cfg: RateLimitConfig = DEFAULT_RATE_LIMIT): number {
  const span = Math.max(0, cfg.maxDelayMs - cfg.minDelayMs);
  // Vary by wall-clock so it isn't predictable; runtime code, not a workflow script.
  const jitter = (Date.now() % (span + 1));
  return cfg.minDelayMs + jitter;
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type SendUsage = { hour: number; day: number };

/** Count outbound sends for an instance in the last rolling hour and 24h. */
export async function getSendUsage(instance: string): Promise<SendUsage> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { hour: 0, day: 0 };

  const now = Date.now();
  const hourAgo = new Date(now - 60 * 60 * 1000).toISOString();
  const dayAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();

  const base = () =>
    supabase
      .from("whatsapp_messages")
      .select("id", { count: "exact", head: true })
      .eq("direction", "outbound")
      .eq("raw_payload->>brand", instance)
      // Count only what the SYSTEM actually sent. Messages captured from outside
      // (auto-responder, replies typed on the phone) carry raw_payload.external
      // and must not burn the anti-ban allowance.
      .is("raw_payload->>external", null);

  const [hourRes, dayRes] = await Promise.all([
    base().gte("created_at", hourAgo),
    base().gte("created_at", dayAgo),
  ]);

  return { hour: hourRes.count ?? 0, day: dayRes.count ?? 0 };
}

export type RateCheck = {
  allowed: boolean;
  reason: string | null;
  usage: SendUsage;
  limits: RateLimitConfig; // effective (warm-up adjusted)
  remaining: { hour: number; day: number };
  warmup: WarmupInfo;
};

/** Is another send allowed right now for this instance? (warm-up aware) */
export async function checkSendAllowed(instance: string): Promise<RateCheck> {
  const base = getRateLimitConfig(instance);
  const warmup = await getWarmupInfo(instance);
  const usage = await getSendUsage(instance);

  // Warm-up caps the daily volume while the number is young; hourly is spread
  // so a small daily allowance isn't burned in one hour.
  const effectiveMaxPerDay = warmup.dailyCap ?? base.maxPerDay;
  const effectiveMaxPerHour = Math.min(base.maxPerHour, Math.max(5, Math.ceil(effectiveMaxPerDay / 4)));
  const limits: RateLimitConfig = {
    ...base,
    maxPerDay: effectiveMaxPerDay,
    maxPerHour: effectiveMaxPerHour,
  };

  let allowed = true;
  let reason: string | null = null;
  if (usage.day >= limits.maxPerDay) {
    allowed = false;
    reason = "daily_cap";
  } else if (usage.hour >= limits.maxPerHour) {
    allowed = false;
    reason = "hourly_cap";
  }

  return {
    allowed,
    reason,
    usage,
    limits,
    remaining: {
      hour: Math.max(0, limits.maxPerHour - usage.hour),
      day: Math.max(0, limits.maxPerDay - usage.day),
    },
    warmup,
  };
}
