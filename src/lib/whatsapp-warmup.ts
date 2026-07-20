import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Number warm-up: a fresh WhatsApp number must ramp its daily volume slowly
 * (blasting on day 1 = instant ban). The daily cap grows with the number's age.
 * Warm-up start dates persist in a JSON file in the app data dir (survives
 * restarts and redeploys).
 */

const DATA_DIR = path.join(process.cwd(), ".data");
const WARMUP_FILE = path.join(DATA_DIR, "wa-warmup.json");

type WarmupStore = Record<string, { startIso: string }>;

/** Absolute daily cap by day-of-warmup (day 1 = first day connected). */
export function scheduledDailyCap(day: number): number {
  if (day <= 1) return 30;
  if (day <= 3) return 50;
  if (day <= 6) return 90;
  if (day <= 9) return 150;
  if (day <= 13) return 220;
  if (day <= 20) return 350;
  return 500; // fully warmed
}

async function readStore(): Promise<WarmupStore> {
  try {
    return JSON.parse(await fs.readFile(WARMUP_FILE, "utf8")) as WarmupStore;
  } catch {
    return {};
  }
}

async function writeStore(store: WarmupStore) {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(WARMUP_FILE, JSON.stringify(store), "utf8");
  } catch {
    /* best effort */
  }
}

/** Set the warm-up start for an instance if not already set. */
export async function ensureWarmupStarted(instance: string, nowIso: string): Promise<void> {
  const store = await readStore();
  if (!store[instance]?.startIso) {
    store[instance] = { startIso: nowIso };
    await writeStore(store);
  }
}

/** Restart the warm-up clock (e.g. after a ban / fresh number). */
export async function resetWarmup(instance: string, nowIso: string): Promise<void> {
  const store = await readStore();
  store[instance] = { startIso: nowIso };
  await writeStore(store);
}

export type WarmupInfo = {
  started: boolean;
  startIso: string | null;
  day: number; // 1-based; 0 if not started
  dailyCap: number | null; // null => not warming (use base cap)
  fullyWarmed: boolean;
};

export async function getWarmupInfo(instance: string): Promise<WarmupInfo> {
  const store = await readStore();
  const startIso = store[instance]?.startIso || null;
  if (!startIso) {
    return { started: false, startIso: null, day: 0, dailyCap: null, fullyWarmed: false };
  }
  const start = new Date(startIso).getTime();
  const ageDays = Math.floor((Date.now() - start) / 86_400_000);
  const day = ageDays + 1;
  const dailyCap = scheduledDailyCap(day);
  return { started: true, startIso, day, dailyCap, fullyWarmed: day > 20 };
}
