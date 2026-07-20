import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * "Send once per number" guard for the automatic after-call WhatsApp message.
 * Backed by the whatsapp_after_call_once table (unique on phone+brand).
 */

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type ClaimResult =
  | { status: "first" } // first time — caller SHOULD send
  | { status: "already_sent" } // already claimed before — caller should SKIP
  | { status: "unavailable" }; // store not configured / error — fail open, caller sends

/**
 * Atomically claim the one-time after-call slot for a phone+brand.
 * The unique constraint guarantees only the first attempt returns "first".
 * Any later attempt returns "already_sent" (23505) → the message is skipped.
 * On any store error we fail open ("unavailable") so messaging is never blocked.
 */
export async function claimAfterCallOnce(phone: string, brand: string): Promise<ClaimResult> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { status: "unavailable" };

  const { error } = await supabase
    .from("whatsapp_after_call_once")
    .insert({ phone, brand });

  if (!error) return { status: "first" };
  if (error.code === "23505") return { status: "already_sent" }; // unique violation

  console.warn("[after-call-once] claim failed, failing open:", error.message);
  return { status: "unavailable" };
}
