import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { getInstanceStatus, isEvolutionConfigured, type InstanceStatus } from "@/lib/whatsapp-evolution";
import { evolutionLineKeys } from "@/lib/whatsapp-evolution-lines";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";
import { ensureWarmupStarted } from "@/lib/whatsapp-warmup";
import { notifyLineEvents, observeLines, probeEvolutionLine, readLineUptime } from "@/lib/whatsapp-line-uptime";
import { sendTelegram } from "@/lib/telegram";

/**
 * Line health check — ALERT ONLY. It never reconnects a line, re-registers its
 * webhook or rebrands it.
 *
 * The monitor this replaces did all three. Reconnecting a session that was still
 * negotiating opened a second socket with the same credentials, WhatsApp called it
 * a conflict and removed the device, so it was switched off on 2026-10-21. It also
 * trusted connectionState, which kept reporting "open" for a line WhatsApp had
 * logged out (Iboria, 17 Nov) and for one that received nothing for six hours
 * (Melsya, 18 Nov). Health here is judged from what actually arrives.
 */

const STATE_FILE = path.join(process.cwd(), ".data", "line-health.json");
const REALERT_MS = 24 * 60 * 60 * 1000;
const SILENT_AFTER_MS = 3 * 60 * 60 * 1000;
/** About one inbound an hour; quieter lines are not judged by silence. */
const BUSY_PER_72H = 24;
/** A "down" must be seen on this many consecutive runs before it is reported. */
const DOWN_CONFIRM_RUNS = 2;

export type Health = "ok" | "down" | "logged_out" | "silent";

type LineState = { health: Health; since: string; alertedAt: string | null; pendingDown: number };
type StoredState = Record<string, LineState>;

export type MonitorResult = {
  instance: string;
  state: string;
  connected: boolean;
  health: Health;
  lastInboundAt: string | null;
  inbound72h: number | null;
  transition: "problem" | "still_problem" | "recovered" | "none";
};

async function loadState(): Promise<StoredState> {
  try {
    return JSON.parse(await fs.readFile(STATE_FILE, "utf8")) as StoredState;
  } catch {
    return {};
  }
}

async function saveState(state: StoredState) {
  try {
    await fs.writeFile(STATE_FILE, JSON.stringify(state, null, 1), "utf8");
  } catch {
    /* best effort */
  }
}

function db() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Evolution's own record of the last disconnect (connectionState does not carry it). */
async function lastDisconnect(instance: string): Promise<{ code: number | null; at: string | null }> {
  const base = (process.env.EVOLUTION_API_BASE || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  if (!base || !key) return { code: null, at: null };
  try {
    const res = await fetch(`${base}/instance/fetchInstances?instanceName=${encodeURIComponent(instance)}`, {
      headers: { apikey: key },
      cache: "no-store",
    });
    const list = (await res.json().catch(() => null)) as Array<{ name?: string; disconnectionReasonCode?: number | null; disconnectionAt?: string | null }> | null;
    const rec = Array.isArray(list) ? list.find((r) => r.name === instance) : null;
    return { code: rec?.disconnectionReasonCode ?? null, at: rec?.disconnectionAt ?? null };
  } catch {
    return { code: null, at: null };
  }
}

/** Last inbound message and the inbound count over the past 72 hours, as stored by the app. */
async function inboundStats(instance: string, nowMs: number): Promise<{ ok: boolean; lastAt: string | null; count72h: number | null }> {
  const supabase = db();
  if (!supabase) return { ok: false, lastAt: null, count72h: null };
  const since = new Date(nowMs - 72 * 60 * 60 * 1000).toISOString();
  try {
    const [last, count] = await Promise.all([
      supabase
        .from("whatsapp_messages")
        .select("created_at")
        .eq("direction", "inbound")
        .eq("raw_payload->>instance", instance)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(1),
      supabase
        .from("whatsapp_messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "inbound")
        .eq("raw_payload->>instance", instance)
        .gte("created_at", since),
    ]);
    if (last.error || count.error) return { ok: false, lastAt: null, count72h: null };
    const lastAt = (last.data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
    return { ok: true, lastAt, count72h: count.count ?? 0 };
  } catch {
    return { ok: false, lastAt: null, count72h: null };
  }
}

function judge(
  status: InstanceStatus,
  disconnect: { code: number | null; at: string | null },
  stats: { ok: boolean; lastAt: string | null; count72h: number | null },
  nowMs: number,
): Health {
  if (!status.connected) return "down";
  if (!stats.ok) return "ok"; // cannot tell — never raise an alarm on a failed lookup
  const lastIn = stats.lastAt ? Date.parse(stats.lastAt) : 0;
  const discAt = disconnect.at ? Date.parse(disconnect.at) : 0;
  // A logout newer than anything received means the device is gone, whatever
  // connectionState claims. A line silent for 72h with an old logout counts too.
  if ((disconnect.code === 401 || disconnect.code === 403) && discAt > lastIn) {
    if (lastIn || nowMs - discAt < 30 * 24 * 60 * 60 * 1000) return "logged_out";
  }
  // Silence only counts inside the working day (from 09:00 Saudi time). Measured
  // from the later of the last message and 09:00, so the night's quiet never
  // reads as a dead line at nine in the morning; the earliest alarm is noon.
  const saudi = new Date(nowMs + 3 * 3_600_000);
  if (saudi.getUTCHours() < 9) return "ok";
  const dayStartMs = Date.UTC(saudi.getUTCFullYear(), saudi.getUTCMonth(), saudi.getUTCDate(), 9) - 3 * 3_600_000;
  const quietSince = Math.max(lastIn, dayStartMs);
  if ((stats.count72h ?? 0) >= BUSY_PER_72H && nowMs - quietSince > SILENT_AFTER_MS) return "silent";
  return "ok";
}

async function pushAlert(instance: string, actionType: string, summaryAr: string, summaryEn: string, metadata: Record<string, unknown>) {
  const supabase = db();
  if (!supabase) return;
  try {
    await supabase.from("admin_activity_notifications").insert({
      actor_username: "whatsapp-monitor",
      actor_display_name: "WhatsApp Monitor",
      action_type: actionType,
      entity_type: "whatsapp_number",
      entity_label: instance,
      summary_ar: summaryAr,
      summary_en: summaryEn,
      metadata,
    });
  } catch {
    /* best effort */
  }
  // The owner's phone too (MC-SUP-01): the bell only helps someone already looking.
  await sendTelegram(`${summaryAr}
${new Date().toLocaleString("ar-EG", { timeZone: "Africa/Cairo" })}`);
}

function describe(health: Health, line: string, num: string, ctx: { code: number | null; at: string | null; lastAt: string | null; count72h: number | null; nowMs: number }) {
  const label = num ? `${line} (${num})` : line;
  if (health === "down") {
    return {
      ar: `🚨 خط واتساب ${label} مفصول — رسايل العملاء عليه مش بتوصل للسيستم.`,
      en: `🚨 WhatsApp line ${label} is disconnected — customer messages are not reaching the system.`,
    };
  }
  if (health === "logged_out") {
    const when = ctx.at ? ctx.at.slice(0, 16).replace("T", " ") : "?";
    return {
      ar: `🚨 واتساب فصل ربط خط ${label} (كود ${ctx.code}، ${when} UTC) — محتاج يتربط تاني بكود من الموبايل. رسايل العملاء مش بتوصل.`,
      en: `🚨 WhatsApp logged out line ${label} (code ${ctx.code}, ${when} UTC) — it must be re-linked from the phone. Customer messages are not arriving.`,
    };
  }
  const hours = ctx.lastAt ? Math.floor((ctx.nowMs - Date.parse(ctx.lastAt)) / 3_600_000) : 0;
  return {
    ar: `⚠️ خط واتساب ${label} ما وصلوش ولا رسالة من ${hours} ساعات، وده مش طبيعي (${ctx.count72h} رسالة في آخر 3 أيام). غالباً مش بيستقبل — راجع الموبايل.`,
    en: `⚠️ WhatsApp line ${label} has received nothing for ${hours} hours, which is unusual (${ctx.count72h} messages in the last 3 days). It is probably not receiving — check the phone.`,
  };
}

/** Lines that carry live customers: every configured Evolution line plus the support line. */
function monitoredLines(): string[] {
  return Array.from(new Set([...evolutionLineKeys(), SUPPORT_INSTANCE]));
}

export async function runWhatsAppMonitor(nowIso: string): Promise<MonitorResult[]> {
  if (!isEvolutionConfigured()) return [];
  const nowMs = Date.parse(nowIso);
  const prev = await loadState();
  const next: StoredState = { ...prev };
  const results: MonitorResult[] = [];

  for (const line of monitoredLines()) {
    const status = await getInstanceStatus(line).catch(
      (): InstanceStatus => ({ instance: line, exists: false, state: "error", connected: false, ownerJid: null }),
    );
    if (!status.exists && !prev[line]) continue;
    if (status.connected) await ensureWarmupStarted(line, nowIso).catch(() => null);

    const [disconnect, stats] = await Promise.all([lastDisconnect(line), inboundStats(line, nowMs)]);
    const before: LineState = prev[line] ?? { health: "ok", since: nowIso, alertedAt: null, pendingDown: 0 };
    let health = judge(status, disconnect, stats, nowMs);

    let pendingDown = 0;
    if (health === "down" && before.health !== "down") {
      pendingDown = (before.pendingDown || 0) + 1;
      if (pendingDown < DOWN_CONFIRM_RUNS) health = before.health;
    }

    const num = status.ownerJid ? `+${status.ownerJid.split("@")[0]}` : "";
    const ctx = { code: disconnect.code, at: disconnect.at, lastAt: stats.lastAt, count72h: stats.count72h, nowMs };
    const meta = { state: status.state, health, disconnectCode: disconnect.code, disconnectAt: disconnect.at, lastInboundAt: stats.lastAt, inbound72h: stats.count72h };
    let transition: MonitorResult["transition"] = "none";
    let since = before.since;
    let alertedAt = before.alertedAt;

    if (health !== before.health) {
      since = nowIso;
      if (health === "ok") {
        transition = "recovered";
        alertedAt = null;
        await pushAlert(line, "whatsapp_recovered", `✅ خط واتساب ${num ? `${line} (${num})` : line} رجع يستقبل طبيعي.`, `✅ WhatsApp line ${num ? `${line} (${num})` : line} is receiving normally again.`, meta);
      } else {
        transition = "problem";
        alertedAt = nowIso;
        const d = describe(health, line, num, ctx);
        await pushAlert(line, `whatsapp_${health}`, d.ar, d.en, meta);
      }
    } else if (health !== "ok" && (!alertedAt || nowMs - Date.parse(alertedAt) >= REALERT_MS)) {
      transition = "still_problem";
      alertedAt = nowIso;
      const days = Math.max(1, Math.floor((nowMs - Date.parse(since)) / REALERT_MS));
      const d = describe(health, line, num, ctx);
      await pushAlert(line, "whatsapp_still_down", `${d.ar} (لسه من ${days} يوم)`, `${d.en} (still, for ${days} day(s))`, meta);
    }

    next[line] = { health, since, alertedAt, pendingDown };
    results.push({ instance: line, state: status.state, connected: status.connected, health, lastInboundAt: stats.lastAt, inbound72h: stats.count72h, transition });
  }

  await saveState(next);

  // Feed the Lines page's connection counter (.data/line-uptime.json) every 5 minutes, so it
  // also covers the hours nobody has the page open. Judged like the page judges it: a line
  // Evolution calls "open" counts as up only if it answers the no-send lookup of its own
  // number (the same probe the page uses), so the two never pull the counter apart.
  // Recording only: it never changes what this monitor decides or alerts.
  try {
    const known = await readLineUptime();
    const observations = await Promise.all(
      results.map(async (r) => {
        if (r.health === "down" || r.health === "logged_out") return { key: r.instance, up: false };
        if (!r.connected) return { key: r.instance, up: null };
        const probe = await probeEvolutionLine(r.instance, known[r.instance]?.number);
        return { key: r.instance, up: probe.alive };
      }),
    );
    const events = await observeLines(observations, nowIso);
    await notifyLineEvents(events);
  } catch {
    /* the counter is a nicety: never fail the monitor over it */
  }
  return results;
}
