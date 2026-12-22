/**
 * Evolution API integration (the "new" WhatsApp system, one instance per number).
 * Instances are named by brand: sanad / birdie / uae.
 */

import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import { evolutionLine, evolutionLineKeys } from "@/lib/whatsapp-evolution-lines";

/**
 * Multi-number pools. Each product line runs a POOL of WhatsApp numbers so send
 * volume spreads across several numbers (lower ban risk) and one ban doesn't take
 * the whole line down. Birdie & Melsya share the same Saudi pool (same numbers).
 * Extra numbers are created on demand from the WhatsApp Numbers page.
 */
const BRAND_POOL: Record<string, string[]> = {
  sanad: ["sanad", "sanad_2", "sanad_3"],
  // "birdie" is RESERVED for technical support (see @/lib/whatsapp-support) and is
  // deliberately absent from the sales pools — sales must never send from, or read,
  // the support line. Birdie & Melsya share the remaining Saudi numbers.
  birdie: ["birdie_2", "birdie_3"],
  melsya: ["birdie_2", "birdie_3"],
  uae: ["uae"],
  // The old support number ("birdie") has been dead since 2026-08-29 — its session
  // could never be revived — so it is dropped from the pool rather than left in to
  // be picked and immediately fail. "birdie_support_2" is the new number.
  birdie_support: ["birdie_support_2"],
  // The number that came back from respond.io. It keeps its own line key so the
  // 10,707 imported threads stay whole, and its pool is exactly itself: a reply
  // has to leave from the number the customer already knows.
  birdie_respond: ["birdie_respond"],
  // Melsya's own Evolution number (+971 54 494 9408), same reasoning as
  // birdie_respond above: it is reply-only and must answer on ITSELF, not out of
  // Birdie's shared Saudi pool. Without this entry its pool was empty, so a
  // reply here silently had nowhere to send from.
  melsya_2: ["melsya_2"],
};

/**
 * Lines that may only ANSWER, never open a conversation.
 *
 * The respond.io number is the whole reason this exists. Every one of its
 * customers knows that number and no other, so a reply must go out on it — but
 * a campaign, or a send with no brand, must never reach for it, or a stranger
 * gets a cold message from a line we are still re-establishing.
 */
/** True for a line that is allowed to reply but never to start. */
export function isReplyOnlyInstance(instance?: string | null): boolean {
  return Boolean(evolutionLine(instance)?.replies_only);
}

/**
 * All instances across every pool, plus every line configured in
 * `.data/evolution-lines.json` — what the QR page, the monitor and the branding
 * iterate.
 *
 * A line that is linked but absent from this list is invisible to both: the QR
 * page refuses to serve it and the monitor never notices when it drops. Reading
 * the file here is what lets a number be added without a build.
 */
export const ALL_INSTANCES: string[] = Array.from(
  new Set([...Object.values(BRAND_POOL).flat(), ...evolutionLineKeys()]),
);

/**
 * The fallback pool for a send with NO brand. Excludes the support number: an
 * unbranded reply must never go out on the technical-support line, which would
 * both confuse the customer and pull a sales thread into the support inbox.
 * Excludes every line in evolution-lines.json too: those are dedicated numbers
 * (Mismon, Iboria, ...) that answer only their own customers — Mismon was the
 * only open number left in here, so a Birdie customer got a reply from it.
 */
const DEFAULT_SEND_INSTANCES: string[] = ALL_INSTANCES.filter(
  (instance) =>
    !BRAND_POOL.birdie_support.includes(instance) &&
    !isReplyOnlyInstance(instance) &&
    !evolutionLine(instance),
);

/**
 * The pool of numbers for a brand (empty if unknown). A line configured in
 * evolution-lines.json is its own pool, so a reply pinned to it can be sent.
 */
export function brandPool(brand?: CallCenterBrand | string | null): string[] {
  const key = String(brand || "").trim().toLowerCase();
  return BRAND_POOL[key] || (evolutionLine(key) ? [key] : []);
}

/** The primary instance for a brand (pool[0]) — kept for backward compatibility. */
export function brandToInstance(brand?: CallCenterBrand | string | null): string | null {
  return brandPool(brand)[0] || null;
}

/** The brand a pool instance belongs to (strips the "_2"/"_3" suffix). */
export function instanceToBrand(instance: string): string {
  return String(instance || "").toLowerCase().replace(/_\d+$/, "");
}

/** Stable, stateless hash so each customer sticks to ONE number in the pool. */
function hashPhone(phone: string): number {
  const s = String(phone || "").replace(/\D/g, "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1_000_000_007;
  return Math.abs(h);
}

function evoConfig() {
  const base = (process.env.EVOLUTION_API_BASE || "").replace(/\/+$/, "");
  const key = process.env.EVOLUTION_API_KEY || "";
  return { base, key };
}

export function isEvolutionConfigured() {
  const { base, key } = evoConfig();
  return Boolean(base && key);
}

async function evoFetch(path: string, init?: RequestInit) {
  const { base, key } = evoConfig();
  if (!base || !key) return { ok: false, status: 500, json: null as Record<string, unknown> | null };
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: { apikey: key, "Content-Type": "application/json", ...(init?.headers || {}) },
    cache: "no-store",
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, json: json as Record<string, unknown> | null };
}

/**
 * The subject (display name) of a WhatsApp group, straight from Evolution.
 * Group message webhooks carry only the SENDER's pushName, never the group's
 * own name, so the inbox falls back to the raw group id until we fetch this.
 * Returns null when Evolution is unreachable or the group is unknown.
 */
export async function fetchGroupSubject(
  instance: string,
  groupJid: string,
): Promise<string | null> {
  try {
    const jid = groupJid.includes("@") ? groupJid : `${groupJid}@g.us`;
    const res = await evoFetch(
      `/group/findGroupInfos/${instance}?groupJid=${encodeURIComponent(jid)}`,
    );
    if (!res.ok || !res.json) return null;
    const subject = (res.json as { subject?: string }).subject;
    return subject && subject.trim() ? subject.trim() : null;
  } catch {
    return null;
  }
}

/** connectionStatus from the instance record (more reliable than connectionState). */
async function fetchInstanceRecordStatus(
  instance: string,
): Promise<{ status: string | null; ownerJid: string | null }> {
  const info = await evoFetch(`/instance/fetchInstances?instanceName=${instance}`);
  const list = Array.isArray(info.json)
    ? (info.json as Array<{ connectionStatus?: string; ownerJid?: string }>)
    : [];
  return { status: list[0]?.connectionStatus ?? null, ownerJid: list[0]?.ownerJid ?? null };
}

/**
 * True when the instance is connected. NOTE: `connectionState` is unreliable in
 * this Evolution version (reports "connecting" for a live number that is even
 * receiving messages), so we also trust the instance record's connectionStatus.
 */
export async function isInstanceOpen(instance: string): Promise<boolean> {
  const res = await evoFetch(`/instance/connectionState/${instance}`);
  const state = (res.json as { instance?: { state?: string } } | null)?.instance?.state;
  if (state === "open") return true;
  const record = await fetchInstanceRecordStatus(instance);
  return record.status === "open";
}

export type InstanceStatus = {
  instance: string;
  exists: boolean;
  state: string; // open | connecting | close | missing
  connected: boolean;
  ownerJid: string | null;
};

/** Full status for one instance (existence + connection state + number). */
export async function getInstanceStatus(instance: string): Promise<InstanceStatus> {
  const res = await evoFetch(`/instance/connectionState/${instance}`);
  const liveState = (res.json as { instance?: { state?: string } } | null)?.instance?.state;
  const record = await fetchInstanceRecordStatus(instance);

  // Missing everywhere -> the instance doesn't exist.
  if (!liveState && !record.status) {
    return { instance, exists: false, state: "missing", connected: false, ownerJid: null };
  }

  // Trust either source reporting "open" (connectionState under-reports).
  const connected = liveState === "open" || record.status === "open";
  const state = connected ? "open" : liveState || record.status || "unknown";

  return { instance, exists: true, state, connected, ownerJid: record.ownerJid };
}

/** Ask Evolution to (re)establish the socket for an instance. */
export async function reconnectInstance(instance: string): Promise<boolean> {
  const res = await evoFetch(`/instance/connect/${instance}`);
  return res.ok;
}

/**
 * Ask Evolution for the current QR image / pairing code for an instance that is
 * waiting to link. Evolution hands back whatever code is live without opening a
 * new socket, so this is safe to poll. Returns nulls when there is no code yet.
 */
export async function getInstanceQr(
  instance: string,
): Promise<{ ok: boolean; qr: string | null; pairingCode: string | null }> {
  const res = await evoFetch(`/instance/connect/${instance}`);
  const j = (res.json || {}) as {
    base64?: string;
    pairingCode?: string | null;
    qrcode?: { base64?: string; pairingCode?: string };
  };
  const qr = j.base64 || j.qrcode?.base64 || null;
  return {
    ok: res.ok,
    qr: qr && qr.startsWith("data:image/") ? qr : null,
    pairingCode: j.pairingCode || j.qrcode?.pairingCode || null,
  };
}

/** All Evolution instances in one call, as a map of name → connectionStatus/ownerJid. */
export async function fetchAllInstanceStates(): Promise<Record<string, { status: string | null; ownerJid: string | null }>> {
  const res = await evoFetch(`/instance/fetchInstances`);
  const list = Array.isArray(res.json)
    ? (res.json as Array<{ name?: string; connectionStatus?: string | null; ownerJid?: string | null }>)
    : [];
  const out: Record<string, { status: string | null; ownerJid: string | null }> = {};
  for (const i of list) {
    if (i?.name) out[i.name] = { status: i.connectionStatus ?? null, ownerJid: i.ownerJid ?? null };
  }
  return out;
}

export async function deleteInstance(instance: string): Promise<void> {
  await evoFetch(`/instance/logout/${instance}`, { method: "DELETE" }).catch(() => null);
  await evoFetch(`/instance/delete/${instance}`, { method: "DELETE" }).catch(() => null);
}

export async function createInstance(instance: string): Promise<boolean> {
  const res = await evoFetch(`/instance/create`, {
    method: "POST",
    body: JSON.stringify({ instanceName: instance, integration: "WHATSAPP-BAILEYS", qrcode: true }),
  });
  return res.ok || res.status === 403 || res.status === 409;
}

/**
 * Create an instance that pulls the number's FULL WhatsApp history the moment it
 * links (the moderation backup lines). `syncFullHistory` tells Baileys to request
 * the whole on-device history after the QR scan; those messages arrive on the
 * webhook as a MESSAGES_SET batch (subscribed in setInstanceWebhookWithHistory).
 * Returns true when the instance exists (created now, or already there: 403/409).
 */
export async function createInstanceWithHistory(instance: string): Promise<boolean> {
  const res = await evoFetch(`/instance/create`, {
    method: "POST",
    body: JSON.stringify({
      instanceName: instance,
      integration: "WHATSAPP-BAILEYS",
      qrcode: true,
      syncFullHistory: true,
    }),
  });
  return res.ok || res.status === 403 || res.status === 409;
}

/** The URL Evolution should POST inbound messages to (this app's Evolution webhook). */
export function getEvolutionWebhookUrl(): string {
  const explicit = process.env.EVOLUTION_WEBHOOK_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const app = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (app) return `${app}/api/whatsapp/evolution/webhook`;
  return "https://system.appsanad.com/api/whatsapp/evolution/webhook";
}

export async function setInstanceWebhook(instance: string, url: string): Promise<boolean> {
  const res = await evoFetch(`/webhook/set/${instance}`, {
    method: "POST",
    body: JSON.stringify({
      // MESSAGES_UPSERT = new messages; MESSAGES_UPDATE = delivery/read receipts
      // (drives the ✓✓ grey → blue ticks).
      webhook: {
        enabled: true,
        url,
        webhookByEvents: false,
        webhookBase64: false,
        events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE"],
        // The webhook route refuses a post without this. Registering the URL
        // without it leaves a number that looks connected and is silently
        // rejected on every message — and this runs on RECOVERY, so it would
        // have broken the line at the exact moment it came back.
        headers: { "x-evolution-token": process.env.EVOLUTION_WEBHOOK_TOKEN || "" },
      },
    }),
  });
  return res.ok;
}

/**
 * Like setInstanceWebhook, but also subscribes MESSAGES_SET — the batch of
 * historical messages Baileys delivers after a full-history sync. Used for the
 * moderation backup lines so the number's existing conversations land on the
 * webhook the moment it links. (The handler that stores that batch is added
 * with the history feature; subscribing it here is harmless until then — an
 * unhandled event is simply acknowledged and ignored.)
 */
export async function setInstanceWebhookWithHistory(instance: string, url: string): Promise<boolean> {
  const res = await evoFetch(`/webhook/set/${instance}`, {
    method: "POST",
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url,
        webhookByEvents: false,
        webhookBase64: false,
        events: ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "MESSAGES_SET"],
        headers: { "x-evolution-token": process.env.EVOLUTION_WEBHOOK_TOKEN || "" },
      },
    }),
  });
  return res.ok;
}

/**
 * Mark inbound customer messages as READ so the customer sees the blue ✓✓ on
 * their side (WhatsApp only turns the ticks blue when we send a read receipt).
 * Best-effort — silently no-ops if keys are missing or the socket is down.
 */
export async function markInstanceMessagesRead(
  instance: string,
  readMessages: Array<{ remoteJid: string; fromMe: boolean; id: string }>,
): Promise<boolean> {
  const keys = readMessages.filter((k) => k.remoteJid && k.id);
  if (!keys.length) return false;
  const res = await evoFetch(`/chat/markMessageAsRead/${instance}`, {
    method: "POST",
    body: JSON.stringify({ readMessages: keys }),
  });
  return res.ok;
}

/** The public base URL of this app (used to build absolute logo URLs for Evolution). */
function getAppBaseUrl(): string {
  const app = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (app) return app;
  return "https://system.appsanad.com";
}

/**
 * Per-number WhatsApp profile branding: what NAME + LOGO the number shows.
 * The "birdie" instance is the technical-support line and carries a support
 * identity; the remaining Saudi numbers (birdie_2/3) sell Birdie & Melsya and are
 * listed explicitly so they do NOT inherit the support name from their base brand.
 */
const INSTANCE_BRANDING: Record<string, { name: string; logo: string }> = {
  sanad: { name: "سند", logo: "/Logos/Sanad.jpg" },
  birdie: { name: "Birdie Technical Support", logo: "/Logos/Birdie.jpg" },
  birdie_2: { name: "Birdie", logo: "/Logos/Birdie.jpg" },
  birdie_3: { name: "Birdie", logo: "/Logos/Birdie.jpg" },
  uae: { name: "Birdie", logo: "/Logos/Birdie.jpg" },
};

/** Set the WhatsApp profile display name for an instance (best-effort). */
export async function updateInstanceProfileName(instance: string, name: string): Promise<boolean> {
  if (!name.trim()) return false;
  const res = await evoFetch(`/chat/updateProfileName/${instance}`, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  return res.ok;
}

/** Set the WhatsApp profile picture for an instance from a URL (best-effort). */
export async function updateInstanceProfilePicture(instance: string, pictureUrl: string): Promise<boolean> {
  if (!pictureUrl.trim()) return false;
  const res = await evoFetch(`/chat/updateProfilePicture/${instance}`, {
    method: "POST",
    body: JSON.stringify({ picture: pictureUrl }),
  });
  return res.ok;
}

/**
 * Apply the brand NAME + LOGO to a connected instance so customers see the product
 * identity on the number's profile. Best-effort; only works while connected.
 */
export async function applyInstanceBranding(instance: string): Promise<{ name: boolean; picture: boolean }> {
  // Pool members (sanad_2, birdie_3, ...) carry their base brand's identity.
  const brand = INSTANCE_BRANDING[instance] || INSTANCE_BRANDING[instanceToBrand(instance)];
  if (!brand) return { name: false, picture: false };
  const logoUrl = brand.logo.startsWith("http") ? brand.logo : `${getAppBaseUrl()}${brand.logo}`;
  const name = await updateInstanceProfileName(instance, brand.name).catch(() => false);
  const picture = await updateInstanceProfilePicture(instance, logoUrl).catch(() => false);
  return { name, picture };
}

export async function setInstanceSettings(instance: string): Promise<boolean> {
  const res = await evoFetch(`/settings/set/${instance}`, {
    method: "POST",
    body: JSON.stringify({ rejectCall: false, groupsIgnore: true, alwaysOnline: true, readMessages: false }),
  });
  return res.ok;
}

/** Look up which pool number this customer last used, so replies keep the same number. */
async function getStickyInstance(customerPhone: string, pool: string[]): Promise<string | null> {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const digits = String(customerPhone || "").replace(/\D/g, "");
  if (!url || !key || !digits || !pool.length) return null;
  try {
    const { createClient } = await import("@supabase/supabase-js");
    const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await supabase
      .from("whatsapp_messages")
      .select("raw_payload, created_at")
      .eq("customer_phone", digits)
      .not("raw_payload->>instance", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const inst = (data?.raw_payload as { instance?: string } | null)?.instance;
    return inst && pool.includes(inst) ? inst : null;
  } catch {
    return null;
  }
}

/**
 * Resolve which Evolution instance to send from — the heart of the multi-number
 * pool. For a given brand the send is distributed EVENLY across its pool, but each
 * customer STICKS to one number (so they never see messages from different numbers):
 *   1) reuse the number this customer already used (if it's still connected),
 *   2) otherwise their stable hash-picked number in the pool,
 *   3) otherwise any other connected number in the pool (resilience if one is banned).
 * A brand is never allowed to send from another brand's pool.
 */
export async function resolveSendInstance(
  brand?: CallCenterBrand | string | null,
  customerPhone?: string | null,
): Promise<string | null> {
  if (!isEvolutionConfigured()) return null;

  const pool = brand ? brandPool(brand) : DEFAULT_SEND_INSTANCES;
  if (!pool.length) return null;

  if (customerPhone) {
    // 1) sticky — the number this customer already talks to.
    const sticky = await getStickyInstance(customerPhone, pool);
    if (sticky && (await isInstanceOpen(sticky))) return sticky;
    // 2) their stable hash-assigned number (even distribution of new customers).
    const picked = pool[hashPhone(customerPhone) % pool.length];
    if (await isInstanceOpen(picked)) return picked;
  }

  // 3) resilience: any connected number in the pool.
  for (const instance of pool) {
    if (await isInstanceOpen(instance)) return instance;
  }
  return null;
}

export type EvolutionSendResult = {
  ok: boolean;
  wa_message_id: string | null;
  error?: string;
  status?: number;
};

function extractMessageId(json: Record<string, unknown> | null): string | null {
  const key = (json?.key as { id?: string } | undefined) || undefined;
  return key?.id || (json?.id as string) || null;
}

/** Pull the most specific error message out of an Evolution error body. */
function extractEvoError(json: Record<string, unknown> | null, status: number): { message: string; closed: boolean } {
  const nested = (json?.response as { message?: string | string[] } | undefined)?.message;
  const nestedMsg = Array.isArray(nested) ? nested.join(", ") : nested;
  const raw = nestedMsg || (json?.message as string) || (json?.error as string) || `Evolution error (${status})`;
  const closed = /connection closed|closed|not.*(open|ready|connected)|logged out/i.test(raw);
  return { message: raw, closed };
}

const NUMBER_UNSTABLE_MSG =
  "الرقم غير مستقر أو مفصول مؤقتاً (Connection Closed). لو الرقم بيفصل باستمرار غالباً متعلّم من واتساب — استخدم رقم نضيف. / WhatsApp number is unstable/disconnected.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST to Evolution, retrying transient "Connection Closed" errors. Baileys sockets
 * briefly reconnect on their own; a healthy number can momentarily report the socket
 * as closed. Instead of failing the send, we nudge a reconnect and retry a few times
 * (the socket recovers within ~1-2s). Non-transient errors are returned immediately.
 */
async function evoPostWithRetry(
  instance: string,
  path: string,
  body: unknown,
  attempts = 3,
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> | null; closed: boolean; message: string }> {
  let last = { ok: false, status: 0, json: null as Record<string, unknown> | null };
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await sleep(1200);
    last = await evoFetch(path, { method: "POST", body: JSON.stringify(body) });
    if (last.ok) return { ...last, closed: false, message: "" };
    const { message, closed } = extractEvoError(last.json, last.status);
    if (!closed) return { ...last, closed: false, message }; // real error — don't retry
    void reconnectInstance(instance); // transient — nudge the socket and retry
  }
  const { message } = extractEvoError(last.json, last.status);
  return { ...last, closed: true, message };
}

export type EvolutionMedia = {
  base64: string;
  mimetype: string;
  fileName: string;
  size?: number;
};

/**
 * Download and decrypt one media file from WhatsApp via Evolution.
 *
 * Returns null once WhatsApp has dropped the file from its CDN (it answers 400),
 * which is why media is stored locally the first time it is seen rather than
 * fetched on demand forever — see @/lib/whatsapp-media-store.
 */
export async function fetchEvolutionMedia(
  instance: string,
  waMessageId: string,
): Promise<EvolutionMedia | null> {
  const res = await evoFetch(`/chat/getBase64FromMediaMessage/${instance}`, {
    method: "POST",
    body: JSON.stringify({ message: { key: { id: waMessageId } }, convertToMp4: false }),
  });
  if (!res.ok || !res.json) return null;

  const json = res.json as { base64?: string; mimetype?: string; fileName?: string; size?: unknown };
  if (!json.base64) return null;

  return {
    base64: json.base64,
    mimetype: String(json.mimetype || "application/octet-stream"),
    fileName: String(json.fileName || waMessageId),
    size: typeof json.size === "number" ? json.size : undefined,
  };
}

/**
 * What to put in Evolution's `number` field for a recipient.
 *
 * WhatsApp now addresses some chats by an opaque @lid instead of a phone
 * number, and a lid is NOT a phone number: it is 13-15 digits, so stripping the
 * "@lid" leaves something that looks like a perfectly valid international
 * number. Sending to that either fails, or — the case worth guarding against —
 * reaches a different real person who never wrote to us. Other teams hit
 * exactly this (evolution-foundation/evo-ai-crm-community#378).
 *
 * Measured on this account: `197006005923910@lid` delivers; the same digits
 * without the suffix are rejected as "exists: false".
 *
 * So an address that already carries a domain is passed through untouched, and
 * a bare number that is too long to be a real one is refused rather than dialled.
 */
export function evolutionRecipient(target: string): { number?: string; error?: string } {
  const raw = String(target || "").trim();
  if (raw.includes("@")) return { number: raw };          // already a jid (…@lid, …@s.whatsapp.net)
  const digits = raw.replace(/\D/g, "");
  if (!digits) return { error: "Invalid number" };
  // E.164 allows 15 digits, but no market we serve uses more than 13. A longer
  // one is a lid that lost its suffix somewhere, and must not be dialled.
  if (digits.length > 13) {
    return { error: "هذه المحادثة بمعرّف وليست برقم — لا يمكن الإرسال إليها بهذا الشكل" };
  }
  return { number: digits };
}

/**
 * Evolution's `quoted` turns a send into a WhatsApp reply to an earlier message.
 * Only the id goes: Evolution finds the message in its own per-line store, and
 * when it cannot (another line, or a message it never saw) it sends without the
 * quote. A missing original never stops the send.
 */
function quotedFor(replyToId?: string | null): { quoted?: { key: { id: string } } } {
  const id = String(replyToId || "").trim();
  return id ? { quoted: { key: { id } } } : {};
}

/** Send a text message through Evolution. `number` = digits with country code. */
export async function sendEvolutionText(
  instance: string,
  number: string,
  text: string,
  replyToId?: string | null,
): Promise<EvolutionSendResult> {
  const to = evolutionRecipient(number);
  if (!to.number) return { ok: false, wa_message_id: null, error: to.error || "Invalid number" };
  const digits = to.number;

  const res = await evoPostWithRetry(instance, `/message/sendText/${instance}`, { number: digits, text, ...quotedFor(replyToId) });

  if (!res.ok) {
    if (res.closed) {
      return { ok: false, wa_message_id: null, error: NUMBER_UNSTABLE_MSG, status: 503 };
    }
    return { ok: false, wa_message_id: null, error: res.message, status: res.status };
  }
  return { ok: true, wa_message_id: extractMessageId(res.json) };
}

/** Send media (base64) through Evolution. */
export async function sendEvolutionMedia(
  instance: string,
  number: string,
  params: { mediaBase64: string; mimeType: string; filename?: string; caption?: string; replyToId?: string | null },
): Promise<EvolutionSendResult> {
  const to = evolutionRecipient(number);
  if (!to.number) return { ok: false, wa_message_id: null, error: to.error || "Invalid number" };
  const digits = to.number;

  const mediatype = params.mimeType.startsWith("image/")
    ? "image"
    : params.mimeType.startsWith("video/")
      ? "video"
      : params.mimeType.startsWith("audio/")
        ? "audio"
        : "document";

  const res = await evoPostWithRetry(instance, `/message/sendMedia/${instance}`, {
    number: digits,
    mediatype,
    mimetype: params.mimeType,
    media: params.mediaBase64,
    fileName: params.filename || "attachment",
    caption: params.caption || undefined,
    ...quotedFor(params.replyToId),
  });

  if (!res.ok) {
    if (res.closed) {
      return { ok: false, wa_message_id: null, error: NUMBER_UNSTABLE_MSG, status: 503 };
    }
    return { ok: false, wa_message_id: null, error: res.message, status: res.status };
  }
  return { ok: true, wa_message_id: extractMessageId(res.json) };
}

/** Send a recorded VOICE NOTE (base64) as a WhatsApp PTT voice message. */
export async function sendEvolutionAudio(
  instance: string,
  number: string,
  audioBase64: string,
): Promise<EvolutionSendResult> {
  const to = evolutionRecipient(number);
  if (!to.number) return { ok: false, wa_message_id: null, error: to.error || "Invalid number" };
  const digits = to.number;

  const res = await evoPostWithRetry(instance, `/message/sendWhatsAppAudio/${instance}`, {
    number: digits,
    audio: audioBase64,
    encoding: true,
  });

  if (!res.ok) {
    if (res.closed) {
      return { ok: false, wa_message_id: null, error: NUMBER_UNSTABLE_MSG, status: 503 };
    }
    return { ok: false, wa_message_id: null, error: res.message, status: res.status };
  }
  return { ok: true, wa_message_id: extractMessageId(res.json) };
}

/** A WhatsApp message key, the way Baileys addresses one message. */
export type EvolutionMessageKey = { remoteJid: string; fromMe: boolean; id: string };

/**
 * The key Evolution itself stored for a message.
 *
 * An edit is refused unless the chat address matches the stored message exactly
 * ("RemoteJid does not match"), and a customer reached through a @lid is stored
 * under the lid, not the phone we keep. Asking Evolution is the only reliable
 * source; null when it does not know the message (sent before the line was
 * linked, or pruned).
 */
export async function findEvolutionMessageKey(
  instance: string,
  waMessageId: string,
): Promise<EvolutionMessageKey | null> {
  if (!instance || !waMessageId) return null;
  const res = await evoFetch(`/chat/findMessages/${instance}`, {
    method: "POST",
    body: JSON.stringify({ where: { key: { id: waMessageId } }, limit: 1 }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!res?.ok || !res.json) return null;
  const box = (res.json as { messages?: unknown }).messages;
  const records: unknown[] = Array.isArray(box)
    ? box
    : Array.isArray((box as { records?: unknown[] } | undefined)?.records)
      ? (box as { records: unknown[] }).records
      : Array.isArray(res.json)
        ? (res.json as unknown[])
        : [];
  const hit = records.find(
    (r) => (r as { key?: { id?: string } })?.key?.id === waMessageId,
  ) as { key?: { remoteJid?: string; fromMe?: boolean } } | undefined;
  if (!hit?.key?.remoteJid) return null;
  return { remoteJid: String(hit.key.remoteJid), fromMe: Boolean(hit.key.fromMe), id: waMessageId };
}

/**
 * Edit a text message we sent (WhatsApp's own "Edit": the customer sees the new
 * text with "Edited" on it). WhatsApp allows it for 15 minutes after sending;
 * the caller checks that, because Evolution 2.3.7's own check never fires.
 */
export async function editEvolutionText(
  instance: string,
  key: EvolutionMessageKey,
  text: string,
): Promise<{ ok: boolean; error?: string; status?: number }> {
  const res = await evoPostWithRetry(instance, `/chat/updateMessage/${instance}`, {
    number: key.remoteJid,
    key,
    text,
  });
  if (!res.ok) {
    return res.closed
      ? { ok: false, error: NUMBER_UNSTABLE_MSG, status: 503 }
      : { ok: false, error: res.message, status: res.status };
  }
  return { ok: true };
}

/** Put (or, with an empty emoji, take back) our reaction on a message. */
export async function sendEvolutionReaction(
  instance: string,
  key: EvolutionMessageKey,
  emoji: string,
): Promise<{ ok: boolean; error?: string; status?: number }> {
  const res = await evoPostWithRetry(instance, `/message/sendReaction/${instance}`, {
    key,
    reaction: emoji,
  });
  if (!res.ok) {
    return res.closed
      ? { ok: false, error: NUMBER_UNSTABLE_MSG, status: 503 }
      : { ok: false, error: res.message, status: res.status };
  }
  return { ok: true };
}
