/**
 * Native (Expo) push tokens for the Mega Chat Android app. This sits ALONGSIDE the
 * existing Web Push (push_subscriptions) — it does not replace or change it. New
 * table `native_push_tokens`, best-effort sends via Expo's push service. Every send
 * is fire-and-forget so it can never slow or break the webhook.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export type NativePushMessage = { title: string; body: string; phone: string };

export async function saveNativeToken(params: {
  username: string;
  team: string | null;
  token: string;
  platform: string | null;
}): Promise<boolean> {
  const supabase = admin();
  if (!supabase || !params.token) return false;
  const { error } = await supabase.from("native_push_tokens").upsert(
    {
      token: params.token,
      username: params.username.toLowerCase(),
      team: params.team,
      platform: params.platform,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "token" },
  );
  return !error;
}

export async function removeNativeToken(token: string): Promise<void> {
  const supabase = admin();
  if (!supabase || !token) return;
  await supabase.from("native_push_tokens").delete().eq("token", token);
}

/** Send an Expo push to a set of tokens. Prunes tokens Expo reports as invalid. */
async function sendExpo(tokens: string[], msg: NativePushMessage): Promise<void> {
  if (!tokens.length) return;
  const messages = tokens.map((to) => ({
    to,
    title: msg.title,
    body: msg.body,
    sound: "default",
    priority: "high",
    channelId: "default",
    data: { phone: msg.phone },
  }));
  try {
    const res = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(messages),
    });
    const json = (await res.json().catch(() => null)) as
      | { data?: { status: string; details?: { error?: string } }[] }
      | null;
    // Drop tokens Expo says are gone so the table stays clean.
    const dead: string[] = [];
    (json?.data || []).forEach((r, i) => {
      if (r?.status === "error" && r.details?.error === "DeviceNotRegistered") dead.push(tokens[i]);
    });
    if (dead.length) {
      const supabase = admin();
      if (supabase) await supabase.from("native_push_tokens").delete().in("token", dead);
    }
  } catch {
    /* best-effort */
  }
}

export async function notifyUserNative(username: string, msg: NativePushMessage): Promise<void> {
  const supabase = admin();
  if (!supabase) return;
  const { data } = await supabase
    .from("native_push_tokens")
    .select("token")
    .eq("username", username.toLowerCase());
  await sendExpo((data || []).map((r) => String((r as { token: string }).token)), msg);
}

export async function notifyTeamNative(team: string, msg: NativePushMessage): Promise<void> {
  const supabase = admin();
  if (!supabase) return;
  const { data } = await supabase.from("native_push_tokens").select("token").eq("team", team);
  await sendExpo((data || []).map((r) => String((r as { token: string }).token)), msg);
}
