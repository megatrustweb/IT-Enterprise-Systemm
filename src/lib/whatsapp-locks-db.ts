import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Live per-conversation lock. Whoever is viewing a conversation holds it; the
 * hold is refreshed by a heartbeat and expires shortly after the viewer leaves,
 * so a closed tab never wedges a chat shut. See supabase/whatsapp_conversation_locks.sql.
 */

/** Seconds without a heartbeat before a lock is considered released. */
export const LOCK_TTL_SECONDS = 45;

/**
 * Master switch for the live per-conversation lock. Set WHATSAPP_LOCKS_ENABLED=false
 * in .env to turn the whole feature off (during testing) without touching any code —
 * sends stop being refused, and the UI stops showing "locked by …". Default: on.
 * NOTE: this is ONLY the one-agent-at-a-time lock. Team isolation (who can see the
 * support line) is separate and always enforced.
 */
export function locksEnabled(): boolean {
  return process.env.WHATSAPP_LOCKS_ENABLED !== "false";
}

export type LockState = {
  held: boolean;
  lockedBy: string | null;
  lockedByName: string | null;
};

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function acquireLock(
  phone: string,
  instance: string,
  user: string,
  name: string,
): Promise<LockState> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { held: true, lockedBy: user, lockedByName: name };

  const { data, error } = await supabase.rpc("acquire_whatsapp_lock", {
    p_phone: phone,
    p_instance: instance || "",
    p_user: user,
    p_name: name,
    p_ttl_seconds: LOCK_TTL_SECONDS,
  });
  if (error || !Array.isArray(data) || !data.length) {
    // Fail OPEN: a lock outage must not stop the team from replying to customers.
    return { held: true, lockedBy: user, lockedByName: name };
  }
  const row = data[0] as { held: boolean; locked_by: string; locked_by_name: string | null };
  return { held: Boolean(row.held), lockedBy: row.locked_by, lockedByName: row.locked_by_name };
}

export async function releaseLock(phone: string, instance: string, user: string): Promise<void> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  await supabase.rpc("release_whatsapp_lock", {
    p_phone: phone,
    p_instance: instance || "",
    p_user: user,
  });
}

/**
 * The current live holder of a conversation, without touching the lock. Used by
 * the send guard: if someone other than the sender holds it, the send is refused.
 */
export async function currentLockHolder(
  phone: string,
  instance: string | null,
): Promise<{ lockedBy: string; lockedByName: string | null } | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;

  let query = supabase
    .from("whatsapp_conversation_locks")
    .select("locked_by, locked_by_name, instance, heartbeat_at")
    .eq("customer_phone", phone)
    .gt("heartbeat_at", new Date(Date.now() - LOCK_TTL_SECONDS * 1000).toISOString());

  // Prefer the exact line the sender is viewing; fall back to any live lock on
  // the phone when the caller doesn't say which conversation it is sending to.
  if (instance) query = query.eq("instance", instance);

  const { data } = await query.limit(1).maybeSingle();
  if (!data) return null;
  return { lockedBy: String(data.locked_by), lockedByName: (data.locked_by_name as string) ?? null };
}
