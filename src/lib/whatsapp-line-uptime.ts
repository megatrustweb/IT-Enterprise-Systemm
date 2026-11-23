import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { withFileLock } from "@/lib/data-list-writer";

/**
 * How long each WhatsApp line has been connected, for the manager's Lines page.
 *
 * Neither Evolution nor Meta keeps a history of a line's connection, so this file does:
 * `.data/line-uptime.json`, one entry per line, written by the 5-minute monitor (cron) and by
 * the Lines page whenever it is open. It holds the start of the current stretch (connected or
 * disconnected), the number the line normally carries, and a re-link in progress.
 *
 * What counts as "disconnected" is deliberate. WhatsApp drops these sockets about every 50
 * minutes and Evolution is back within two seconds (seen 23 times on one line on 2026-11-20,
 * nothing lost). A counter that restarted at each of those would only ever read "less than an
 * hour", so a drop counts only once it has been seen for DOWN_CONFIRM_MS.
 *
 * Nothing here touches a line: it records what the callers observed and nothing else.
 */

const FILE = path.join(process.cwd(), ".data", "line-uptime.json");
/** A drop shorter than this is the routine reconnect, not an outage. */
const DOWN_CONFIRM_MS = 4 * 60 * 1000;
/** Only rewrite the file for a bare "still the same" check this often. */
const TOUCH_EVERY_MS = 60 * 1000;

export type UptimeEntry = {
  up: boolean;
  /** Start of the current stretch. */
  since: string;
  source: "observed" | "last_link" | "first_message" | "last_message";
  checkedAt: string;
  /** A drop seen but not yet confirmed (see DOWN_CONFIRM_MS). */
  downSeenAt: string | null;
  /** Digits of the number this line carries; the yardstick for a re-link. */
  number: string | null;
  /** A re-link put a different number on this line. Cleared when the right one is back. */
  wrongNumber: { expected: string; got: string; at: string } | null;
  /** A re-link started from the Lines page and not finished yet. */
  relink: { by: string; byName: string; startedAt: string } | null;
};

type Store = Record<string, UptimeEntry>;

export type Observation = {
  key: string;
  /** null = could not tell (Evolution or Meta did not answer): changes nothing. */
  up: boolean | null;
  number?: string | null;
};

export type LineEvent =
  | { kind: "relinked"; key: string; by: string; byName: string; number: string | null }
  | { kind: "wrong_number"; key: string; expected: string; got: string; by: string | null };

export const digitsOf = (value: unknown): string => String(value ?? "").split("@")[0].split(":")[0].replace(/\D/g, "");

async function readStore(): Promise<Store> {
  try {
    const raw = JSON.parse(await fs.readFile(FILE, "utf8"));
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Store) : {};
  } catch {
    return {};
  }
}

async function writeStore(store: Store): Promise<void> {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 1), { encoding: "utf8", mode: 0o600 });
  await fs.rename(tmp, FILE);
}

export async function readLineUptime(): Promise<Store> {
  return readStore();
}

/**
 * The liveness test that sends nothing: look the line's own number up over its own socket.
 * true = answered; false = Evolution answered that the socket is closed (a logged-out line it
 * still calls "open" fails here with 428 Connection Closed); null = could not tell.
 */
export async function probeEvolutionLine(key: string, ownDigits: string | null | undefined, timeoutMs = 8_000): Promise<{ alive: boolean | null; ms: number | null }> {
  const base = (process.env.EVOLUTION_API_BASE || "").replace(/\/+$/, "");
  const apiKey = process.env.EVOLUTION_API_KEY || "";
  const own = digitsOf(ownDigits);
  if (!base || !apiKey || !own) return { alive: null, ms: null };
  const started = Date.now();
  try {
    const res = await fetch(`${base}/chat/whatsappNumbers/${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { apikey: apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ numbers: [own] }),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.text().catch(() => "");
    const ms = Date.now() - started;
    if (res.ok) return { alive: true, ms };
    if (res.status === 400 || res.status === 428 || res.status === 500) return { alive: false, ms };
    return { alive: null, ms };
  } catch {
    return { alive: null, ms: null };
  }
}

/** Record what was just seen for each line. Returns the events worth telling the admin about. */
export async function observeLines(observations: Observation[], nowIso: string): Promise<LineEvent[]> {
  const usable = observations.filter((o) => o && o.key && o.up !== null);
  if (!usable.length) return [];
  return withFileLock(FILE, async () => {
    const store = await readStore();
    const events: LineEvent[] = [];
    const nowMs = Date.parse(nowIso);
    let changed = false;
    for (const o of usable) {
      const num = digitsOf(o.number);
      const prev = store[o.key];
      if (!prev) {
        store[o.key] = {
          up: Boolean(o.up),
          since: nowIso,
          source: "observed",
          checkedAt: nowIso,
          downSeenAt: null,
          number: o.up && num ? num : null,
          wrongNumber: null,
          relink: null,
        };
        changed = true;
        continue;
      }
      const e: UptimeEntry = { ...prev };
      if (o.up) {
        if (!e.up) {
          e.up = true;
          e.since = nowIso;
          e.source = "observed";
        }
        e.downSeenAt = null;
        if (num) {
          if (!e.number) e.number = num;
          else if (num !== e.number) {
            if (!e.wrongNumber || e.wrongNumber.got !== num) {
              e.wrongNumber = { expected: e.number, got: num, at: nowIso };
              events.push({ kind: "wrong_number", key: o.key, expected: e.number, got: num, by: e.relink?.by ?? null });
            }
          } else e.wrongNumber = null;
        }
        if (e.relink) {
          events.push({ kind: "relinked", key: o.key, by: e.relink.by, byName: e.relink.byName, number: num || null });
          e.relink = null;
        }
      } else if (e.up) {
        if (!e.downSeenAt) e.downSeenAt = nowIso;
        else if (nowMs - Date.parse(e.downSeenAt) >= DOWN_CONFIRM_MS) {
          e.up = false;
          e.since = e.downSeenAt;
          e.source = "observed";
          e.downSeenAt = null;
        }
      }
      const material =
        e.up !== prev.up ||
        e.since !== prev.since ||
        e.downSeenAt !== prev.downSeenAt ||
        e.number !== prev.number ||
        JSON.stringify(e.wrongNumber) !== JSON.stringify(prev.wrongNumber) ||
        JSON.stringify(e.relink) !== JSON.stringify(prev.relink);
      if (material || !prev.checkedAt || nowMs - Date.parse(prev.checkedAt) >= TOUCH_EVERY_MS) {
        e.checkedAt = nowIso;
        store[o.key] = e;
        changed = true;
      }
    }
    if (changed) await writeStore(store);
    return events;
  });
}

/**
 * A re-link is starting from the Lines page: the line is not linked, so its connected stretch
 * is over now (not after the confirmation wait), and the next "connected" is the re-link.
 */
export async function markRelinkStarted(key: string, by: string, byName: string, nowIso: string, number: string | null): Promise<UptimeEntry> {
  return withFileLock(FILE, async () => {
    const store = await readStore();
    const prev = store[key];
    const num = digitsOf(number);
    const e: UptimeEntry = prev
      ? { ...prev }
      : { up: false, since: nowIso, source: "observed", checkedAt: nowIso, downSeenAt: null, number: num || null, wrongNumber: null, relink: null };
    if (e.up) {
      e.up = false;
      e.since = e.downSeenAt || nowIso;
      e.source = "observed";
    }
    e.downSeenAt = null;
    if (!e.number && num) e.number = num;
    e.relink = { by, byName, startedAt: nowIso };
    e.checkedAt = nowIso;
    store[key] = e;
    await writeStore(store);
    return e;
  });
}

/** The admin accepts the number now on the line as its right number (after a deliberate change). */
export async function acceptLineNumber(key: string, nowIso: string): Promise<boolean> {
  return withFileLock(FILE, async () => {
    const store = await readStore();
    const e = store[key];
    if (!e?.wrongNumber) return false;
    store[key] = { ...e, number: e.wrongNumber.got, wrongNumber: null, checkedAt: nowIso };
    await writeStore(store);
    return true;
  });
}

const fmt = (digits: string | null) => (digits ? `+${digits}` : "?");

/** Put each event on the admin's bell (admin_activity_notifications), best effort. */
export async function notifyLineEvents(events: LineEvent[], labelOf: (key: string) => string = (k) => k): Promise<void> {
  if (!events.length) return;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return;
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const rows = events.map((ev) => {
    const label = labelOf(ev.key);
    if (ev.kind === "relinked") {
      return {
        actor_username: ev.by,
        actor_display_name: ev.byName,
        action_type: "whatsapp_relinked",
        entity_type: "whatsapp_number",
        entity_label: ev.key,
        summary_ar: `✅ ${ev.byName} رجّع ربط خط ${label} (${fmt(ev.number)}) من صفحة الخطوط.`,
        summary_en: `✅ ${ev.byName} re-linked line ${label} (${fmt(ev.number)}) from the Lines page.`,
        metadata: { line: ev.key, number: ev.number },
      };
    }
    return {
      actor_username: ev.by || "whatsapp-lines",
      actor_display_name: ev.by || "WhatsApp Lines",
      action_type: "whatsapp_relink_wrong_number",
      entity_type: "whatsapp_number",
      entity_label: ev.key,
      summary_ar: `🚨 خط ${label} اتربط برقم مختلف: ${fmt(ev.got)} بدل ${fmt(ev.expected)}. رسايل الرقم الجديد بتدخل السيستم باسم الخط ده — راجعه فوراً.`,
      summary_en: `🚨 Line ${label} was linked to a different number: ${fmt(ev.got)} instead of ${fmt(ev.expected)}. That number's chats now enter the system as this line — check it now.`,
      metadata: { line: ev.key, expected: ev.expected, got: ev.got },
    };
  });
  try {
    await db.from("admin_activity_notifications").insert(rows);
  } catch {
    /* best effort */
  }
}
