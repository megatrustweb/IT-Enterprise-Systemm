import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  ALL_INSTANCES,
  applyInstanceBranding,
  getEvolutionWebhookUrl,
  getInstanceStatus,
  isEvolutionConfigured,
  reconnectInstance,
  setInstanceWebhook,
  type InstanceStatus,
} from "@/lib/whatsapp-evolution";
import { ensureWarmupStarted } from "@/lib/whatsapp-warmup";

const STATE_FILE = path.join(os.tmpdir(), "wa-monitor-state.json");

type StoredState = Record<
  string,
  { state: string; connected: boolean; reconnectAttempts: number; lastChangeAt: string; ownerJid: string | null }
>;

type Transition = "disconnected" | "recovered" | "reconnecting" | "none";

export type MonitorResult = {
  instance: string;
  state: string;
  connected: boolean;
  transition: Transition;
  reconnectAttempts: number;
  ownerJid: string | null;
};

async function loadState(): Promise<StoredState> {
  try {
    const raw = await fs.readFile(STATE_FILE, "utf8");
    return JSON.parse(raw) as StoredState;
  } catch {
    return {};
  }
}

async function saveState(state: StoredState) {
  try {
    await fs.writeFile(STATE_FILE, JSON.stringify(state), "utf8");
  } catch {
    /* best effort */
  }
}

function alertClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function pushAlert(params: {
  instance: string;
  actionType: string;
  summaryAr: string;
  summaryEn: string;
  metadata?: Record<string, unknown>;
}) {
  const supabase = alertClient();
  if (!supabase) return;
  try {
    await supabase.from("admin_activity_notifications").insert({
      actor_username: "whatsapp-monitor",
      actor_display_name: "WhatsApp Monitor",
      action_type: params.actionType,
      entity_type: "whatsapp_number",
      entity_label: params.instance,
      summary_ar: params.summaryAr,
      summary_en: params.summaryEn,
      metadata: params.metadata ?? {},
    });
  } catch {
    /* best effort */
  }
}

/**
 * Check every existing Evolution instance, auto-reconnect the disconnected ones,
 * and raise a dashboard alert on any status transition. Idempotent — only alerts
 * when the state actually changes (not on every tick).
 */
export async function runWhatsAppMonitor(nowIso: string): Promise<MonitorResult[]> {
  if (!isEvolutionConfigured()) return [];

  const prev = await loadState();
  const next: StoredState = { ...prev };
  const results: MonitorResult[] = [];

  const statuses = await Promise.all(
    ALL_INSTANCES.map((instance) => getInstanceStatus(instance).catch((): InstanceStatus => ({
      instance,
      exists: false,
      state: "error",
      connected: false,
      ownerJid: null,
    }))),
  );

  for (const status of statuses) {
    // Don't monitor instances that were never created.
    if (!status.exists && !prev[status.instance]) continue;

    // Begin the warm-up clock the first time a number is seen connected.
    if (status.connected) await ensureWarmupStarted(status.instance, nowIso);

    const before = prev[status.instance];
    const wasConnected = before?.connected ?? false;
    let transition: Transition = "none";
    let reconnectAttempts = before?.reconnectAttempts ?? 0;

    if (wasConnected && !status.connected) {
      // Just dropped -> alert + try to reconnect.
      transition = "disconnected";
      reconnectAttempts = 1;
      await reconnectInstance(status.instance);
      await pushAlert({
        instance: status.instance,
        actionType: "whatsapp_disconnected",
        summaryAr: `⚠️ رقم واتساب "${status.instance}" فصل (${status.state}). جاري إعادة الاتصال تلقائياً.`,
        summaryEn: `⚠️ WhatsApp number "${status.instance}" disconnected (${status.state}). Auto-reconnecting.`,
        metadata: { state: status.state },
      });
    } else if (!wasConnected && status.connected) {
      // Came back (or seen connected for the first time). Re-register the inbound
      // webhook and (re)apply the brand name + logo so the number always shows the
      // product identity to customers. Best-effort — never blocks the monitor.
      transition = "recovered";
      reconnectAttempts = 0;
      await setInstanceWebhook(status.instance, getEvolutionWebhookUrl()).catch(() => null);
      await applyInstanceBranding(status.instance).catch(() => null);
      await pushAlert({
        instance: status.instance,
        actionType: "whatsapp_recovered",
        summaryAr: `✅ رقم واتساب "${status.instance}" رجع متصل.`,
        summaryEn: `✅ WhatsApp number "${status.instance}" is back online.`,
        metadata: { ownerJid: status.ownerJid },
      });
    } else if (!status.connected && before) {
      // Still down -> keep nudging a reconnect (bounded, no repeat alert).
      transition = "reconnecting";
      reconnectAttempts = (before.reconnectAttempts ?? 0) + 1;
      if (reconnectAttempts <= 20) await reconnectInstance(status.instance);
      // Escalate once after sustained downtime.
      if (reconnectAttempts === 5) {
        await pushAlert({
          instance: status.instance,
          actionType: "whatsapp_still_down",
          summaryAr: `🚨 رقم واتساب "${status.instance}" لسه مفصول بعد عدة محاولات — قد يكون محتاج إعادة مسح QR أو اتبلك.`,
          summaryEn: `🚨 WhatsApp number "${status.instance}" is still down after several retries — may need a QR re-scan or could be banned.`,
          metadata: { state: status.state, attempts: reconnectAttempts },
        });
      }
    }

    const changed = !before || before.connected !== status.connected || before.state !== status.state;
    next[status.instance] = {
      state: status.state,
      connected: status.connected,
      reconnectAttempts,
      lastChangeAt: changed ? nowIso : before?.lastChangeAt || nowIso,
      ownerJid: status.ownerJid,
    };

    results.push({
      instance: status.instance,
      state: status.state,
      connected: status.connected,
      transition,
      reconnectAttempts,
      ownerJid: status.ownerJid,
    });
  }

  await saveState(next);
  return results;
}
