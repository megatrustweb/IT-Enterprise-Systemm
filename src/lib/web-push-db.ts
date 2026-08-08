import webpush from "web-push";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Web Push — background notifications for the mobile app. Subscriptions live in
 * push_subscriptions; the webhook calls notifyAgents() when a new customer
 * message arrives so agents are alerted even with the app closed.
 */

let configured = false;
function ensureConfigured(): boolean {
  if (configured) return true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@example.com";
  if (!pub || !priv) return false;
  webpush.setVapidDetails(subject, pub, priv);
  configured = true;
  return true;
}

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type PushSubRow = { endpoint: string; p256dh: string; auth: string };

export type PushPayload = {
  title: string;
  body: string;
  /** Deep link opened when the notification is tapped. */
  url?: string;
  /** Groups notifications for the same chat so they collapse instead of stacking. */
  tag?: string;
  /** "call" makes the service worker alert it like an incoming call (vibrate, sticky). */
  kind?: "message" | "call";
};

/** Send one payload to a set of subscriptions; prune the ones WhatsApp/FCM rejects. */
async function sendToSubs(subs: PushSubRow[], payload: PushPayload) {
  if (!ensureConfigured() || !subs.length) return { sent: 0, pruned: 0 };
  const supabase = getSupabaseAdmin();
  const body = JSON.stringify(payload);
  let sent = 0;
  const dead: string[] = [];

  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
        );
        sent++;
      } catch (err) {
        // 404/410 = the subscription is gone (app uninstalled / permission revoked).
        const code = (err as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) dead.push(s.endpoint);
      }
    }),
  );

  if (supabase && dead.length) {
    await supabase.from("push_subscriptions").delete().in("endpoint", dead);
  }
  return { sent, pruned: dead.length };
}

/** Notify every subscription belonging to a team (e.g. all birdie_support agents). */
export async function notifyTeam(team: string, payload: PushPayload) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { sent: 0, pruned: 0 };
  const { data } = await supabase
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("team", team);
  return sendToSubs((data as PushSubRow[]) || [], payload);
}

/** Notify a specific agent (all their devices). */
export async function notifyUser(username: string, payload: PushPayload) {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { sent: 0, pruned: 0 };
  const { data } = await supabase
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("username", String(username).toLowerCase());
  return sendToSubs((data as PushSubRow[]) || [], payload);
}
