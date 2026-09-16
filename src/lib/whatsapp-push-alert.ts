import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { notifyTeam, notifyUser } from "@/lib/web-push-db";
import { notifyTeamNative, notifyUserNative } from "@/lib/native-push-db";
import { isSupportInstance, SUPPORT_TEAM } from "@/lib/whatsapp-support";

/**
 * Decide who to notify for a new inbound customer message and send the push.
 *
 * - Support line (birdie) → the whole support team (shared queue).
 * - Any other line → the agent who owns that customer, if assigned.
 *
 * Fire-and-forget: the webhook must answer fast, so this never blocks it.
 */
function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function pushNewMessageAlert(params: {
  instance: string;
  customerPhone: string;
  pushName: string | null;
  body: string;
}) {
  void run(params).catch(() => null);
}

async function run(params: { instance: string; customerPhone: string; pushName: string | null; body: string }) {
  const title = params.pushName?.trim() || params.customerPhone;
  const preview = params.body.length > 80 ? `${params.body.slice(0, 80)}…` : params.body;
  const payload = {
    title,
    body: preview,
    url: `/m?phone=${encodeURIComponent(params.customerPhone)}`,
    // One notification bubble per customer — a burst collapses instead of stacking.
    tag: `chat-${params.customerPhone}`,
  };

  // Same alert also goes to the Mega Chat mobile app (Expo push) — best-effort,
  // parallel to Web Push, so a native-side hiccup never affects web delivery.
  const native = { title, body: preview, phone: params.customerPhone };

  if (isSupportInstance(params.instance)) {
    await notifyTeam(SUPPORT_TEAM, payload);
    await notifyTeamNative(SUPPORT_TEAM, native).catch(() => null);
    return;
  }

  // Non-support: notify the owning agent, if this customer is assigned to one.
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  const { data } = await supabase
    .from("customer_owners")
    .select("owner_username")
    .eq("customer_phone", params.customerPhone)
    .maybeSingle();
  const owner = (data as { owner_username?: string } | null)?.owner_username;
  if (owner) {
    await notifyUser(owner, payload);
    await notifyUserNative(owner, native).catch(() => null);
  }
}
