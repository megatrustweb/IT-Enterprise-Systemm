import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { appendListEntry } from "@/lib/data-list-writer";
import {
  EVOLUTION_LINES_FILE,
  evolutionLine,
  moderationLines,
  resetEvolutionLinesCache,
} from "@/lib/whatsapp-evolution-lines";
import {
  applyInstanceBranding,
  createInstanceWithHistory,
  fetchAllInstanceStates,
  getInstanceQr,
  getEvolutionWebhookUrl,
  isEvolutionConfigured,
  setInstanceSettings,
  setInstanceWebhookWithHistory,
} from "@/lib/whatsapp-evolution";
import { ensureWarmupStarted, getWarmupInfo } from "@/lib/whatsapp-warmup";

/**
 * The Moderation WhatsApp Lines feature (reem.youssif / dr.nessren).
 *
 * The plan the owner set: 30 new Evolution numbers, 6 to each of the 5 moderation
 * agents, linked gradually. On link, the number pulls its full WhatsApp history and
 * it appears in that moderator's normal inbox (routed by the line's distribute_to),
 * each line carrying its own colour mark so a merged thread still shows which number
 * a message came in on. Every line warms up on the same anti-ban schedule as the
 * Melsya line (whatsapp-warmup.ts) — the daily cap grows on its own from the day it
 * connects.
 *
 * STRICTLY ADDITIVE. This never edits or removes an existing line: a new line is a
 * new entry appended to .data/evolution-lines.json (appendListEntry), and the four
 * lines already there — and whatever the moderation team already works — are left
 * exactly as they are.
 */

export const SLOTS_PER_AGENT = 6;

/** A distinct accent per slot, so an agent's six lines never share a colour. */
const SLOT_COLORS = ["#f59e0b", "#14b8a6", "#6366f1", "#ec4899", "#22c55e", "#0ea5e9"] as const;

const MODERATION_BRAND = "moderation";

export type ModerationLineSlot = {
  /** The Evolution instance key, e.g. mod_m_1041_1. */
  key: string;
  /** 1-based slot number for this agent (1..SLOTS_PER_AGENT). */
  slot: number;
  /** A config entry exists for this slot (it has been provisioned). */
  provisioned: boolean;
  /** The line's display mark, set at provisioning. */
  label: string | null;
  color: string | null;
  /** Live Evolution connection state. */
  state: "open" | "connecting" | "close" | "missing" | "unknown";
  connected: boolean;
  /** The linked number, formatted, when known. */
  number: string | null;
  /** Warm-up day (1-based; 0 when the line has never connected). */
  warmupDay: number;
  /** Today's anti-ban send cap, or null before warm-up starts. */
  warmupCap: number | null;
};

export type ModerationAgentLines = {
  username: string;
  displayName: string;
  active: boolean;
  slots: ModerationLineSlot[];
};

export type ModerationLinesBoard = {
  ok: true;
  configured: boolean;
  slotsPerAgent: number;
  agents: ModerationAgentLines[];
};

type AgentRow = { username: string; display_name: string | null; role: string | null; status: string | null };

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** The instance key for a (moderator, slot) pair — deterministic and reversible. */
export function moderationLineKey(username: string, slot: number): string {
  const slug = lower(username).replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return `mod_${slug}_${slot}`;
}

/** "+966 59 549 0006" style, best-effort. */
function formatNumber(digits: string | null | undefined): string | null {
  const d = String(digits || "").replace(/\D/g, "");
  if (!d) return null;
  const cc = ["966", "971", "20"].find((c) => d.startsWith(c));
  if (!cc) return `+${d}`;
  const rest = d.slice(cc.length);
  if (cc === "20") return `+20 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`.trim();
  return `+${cc} ${rest.slice(0, 2)} ${rest.slice(2, 5)} ${rest.slice(5)}`.trim();
}

function digitsOf(jid: string | null | undefined): string {
  return String(jid || "").split("@")[0]?.replace(/\D/g, "") || "";
}

/**
 * The moderation agents, from call_center_agents (team = moderation, managers
 * excluded). Resolved here directly — not through fetchModerators — because that
 * one drops any agent without an Odoo salesperson, and a line belongs to the
 * WhatsApp agent whether or not Odoo knows them yet.
 */
async function moderationAgents(): Promise<AgentRow[]> {
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase
    .from("call_center_agents")
    .select("username, display_name, role, status")
    .eq("team", "moderation");
  return ((data || []) as AgentRow[])
    .filter((a) => a.username && lower(a.role) !== "manager")
    .sort((a, b) => String(a.display_name || a.username).localeCompare(String(b.display_name || b.username), "ar"));
}

function stateOf(status: string | null | undefined, present: boolean): ModerationLineSlot["state"] {
  if (!present) return "missing";
  const s = lower(status);
  if (s === "open") return "open";
  if (s === "connecting") return "connecting";
  if (s === "close") return "close";
  return "unknown";
}

/** The full board: every moderation agent with their six line slots and live state. */
export async function moderationLinesBoard(): Promise<ModerationLinesBoard> {
  const configured = isEvolutionConfigured();
  const [agents, states] = await Promise.all([
    moderationAgents(),
    configured ? fetchAllInstanceStates().catch(() => ({})) : Promise.resolve({} as Record<string, { status: string | null; ownerJid: string | null }>),
  ]);

  const rows: ModerationAgentLines[] = [];
  for (const a of agents) {
    const username = lower(a.username);
    const slots: ModerationLineSlot[] = [];
    for (let slot = 1; slot <= SLOTS_PER_AGENT; slot += 1) {
      const key = moderationLineKey(username, slot);
      const cfg = evolutionLine(key);
      const live = states[key];
      const present = Boolean(live);
      const warm = await getWarmupInfo(key);
      slots.push({
        key,
        slot,
        provisioned: Boolean(cfg?.moderation),
        label: cfg?.label ?? null,
        color: cfg?.color ?? null,
        state: stateOf(live?.status, present),
        connected: lower(live?.status) === "open",
        number: formatNumber(digitsOf(live?.ownerJid)),
        warmupDay: warm.started ? warm.day : 0,
        warmupCap: warm.dailyCap,
      });
    }
    rows.push({
      username,
      displayName: String(a.display_name || a.username),
      active: lower(a.status || "active") !== "inactive" && lower(a.status || "active") !== "paused" ? true : lower(a.status) === "active",
      slots,
    });
  }
  return { ok: true, configured, slotsPerAgent: SLOTS_PER_AGENT, agents: rows };
}

export type ProvisionResult = { ok: boolean; key?: string; added?: boolean; error?: string; message?: string };

/**
 * Provision ONE moderation line slot: create its Evolution instance with full
 * history-sync, point it at the webhook, apply the standard settings, and append
 * its entry to evolution-lines.json (distribute_to = the moderator, moderation:true,
 * its colour mark). Idempotent — a slot already provisioned returns added:false and
 * changes nothing. Linking (QR) is a separate, later step.
 */
export async function provisionModerationLine(opts: {
  username: string;
  slot: number;
  label?: string;
  color?: string;
}): Promise<ProvisionResult> {
  if (!isEvolutionConfigured()) {
    return { ok: false, error: "not_configured", message: "Evolution مش متظبط على السيرفر" };
  }
  const username = lower(opts.username);
  const slot = Math.trunc(Number(opts.slot));
  if (!/^[a-z0-9._-]{2,40}$/.test(username)) {
    return { ok: false, error: "bad_agent", message: "اسم المستخدم غير صالح" };
  }
  if (!Number.isFinite(slot) || slot < 1 || slot > SLOTS_PER_AGENT) {
    return { ok: false, error: "bad_slot", message: `رقم الخط لازم يكون بين 1 و ${SLOTS_PER_AGENT}` };
  }

  // The moderator must be a real moderation agent (never provision for someone else).
  const agents = await moderationAgents();
  const agent = agents.find((a) => lower(a.username) === username);
  if (!agent) {
    return { ok: false, error: "not_moderator", message: "ده مش من إيجنتس المودريشن" };
  }

  const key = moderationLineKey(username, slot);
  const color = typeof opts.color === "string" && /^#[0-9a-fA-F]{6}$/.test(opts.color.trim())
    ? opts.color.trim()
    : SLOT_COLORS[(slot - 1) % SLOT_COLORS.length];
  const label = (typeof opts.label === "string" && opts.label.trim()
    ? opts.label.trim()
    : `${agent.display_name || username} ${slot}`
  ).slice(0, 60);

  // Create the Evolution instance (full history) + webhook + settings BEFORE writing
  // the config, so a half-made line never ends up in the routing file.
  const created = await createInstanceWithHistory(key);
  if (!created) {
    return { ok: false, error: "create_failed", message: "Evolution رفض إنشاء الخط — جرّب تاني" };
  }
  await setInstanceWebhookWithHistory(key, getEvolutionWebhookUrl()).catch(() => false);
  await setInstanceSettings(key).catch(() => false);

  const written = await appendListEntry({
    file: EVOLUTION_LINES_FILE,
    backupName: "evolution-lines",
    entry: {
      key,
      brand: MODERATION_BRAND,
      distribute_to: [username],
      moderation: true,
      label,
      color,
    },
  });
  if (!written.ok) {
    return { ok: false, error: written.error, message: written.message };
  }
  resetEvolutionLinesCache();
  return { ok: true, key, added: written.added };
}

export type ModerationLineLinkState = {
  ok: boolean;
  key?: string;
  phase?: "connecting" | "connected" | "no_code";
  qr?: string | null;
  pairingCode?: string | null;
  number?: string | null;
  error?: string;
  message?: string;
};

/** Belongs-to check: this key is a provisioned moderation line. */
function assertModerationKey(key: string): boolean {
  const k = lower(key);
  return Boolean(evolutionLine(k)?.moderation) || moderationLines().some((l) => l.key === k);
}

/**
 * Drive the QR link for one moderation line: fetch its current code, and when it
 * has connected, start its warm-up clock (day 1 = today) and push the brand
 * identity onto the profile. Safe to poll.
 */
export async function moderationLineLink(key: string): Promise<ModerationLineLinkState> {
  const k = lower(key);
  if (!assertModerationKey(k)) {
    return { ok: false, error: "bad_line", message: "الخط ده مش من خطوط المودريشن" };
  }
  const states = await fetchAllInstanceStates().catch(() => ({} as Record<string, { status: string | null; ownerJid: string | null }>));
  const live = states[k];
  if (live && lower(live.status) === "open") {
    const nowIso = new Date().toISOString();
    await ensureWarmupStarted(k, nowIso);
    await applyInstanceBranding(k).catch(() => undefined);
    return { ok: true, key: k, phase: "connected", qr: null, pairingCode: null, number: formatNumber(digitsOf(live.ownerJid)) };
  }
  const code = await getInstanceQr(k).catch(() => null);
  if (!code || (!code.qr && !code.pairingCode)) {
    return { ok: true, key: k, phase: "no_code", qr: null, pairingCode: null, number: null };
  }
  return { ok: true, key: k, phase: "connecting", qr: code.qr, pairingCode: code.pairingCode, number: null };
}
