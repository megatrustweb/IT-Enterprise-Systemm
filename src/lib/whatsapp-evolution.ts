/**
 * Evolution API integration (the "new" WhatsApp system, one instance per number).
 * Instances are named by brand: sanad / birdie / uae.
 */

import type { CallCenterBrand } from "@/lib/call-center-workspaces";

const BRAND_INSTANCE: Record<string, string> = {
  sanad: "sanad",
  birdie: "birdie",
  uae: "uae",
};

export function brandToInstance(brand?: CallCenterBrand | string | null): string | null {
  const key = String(brand || "").trim().toLowerCase();
  return BRAND_INSTANCE[key] || null;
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

export const ALL_INSTANCES = Object.values(BRAND_INSTANCE);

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

export async function setInstanceWebhook(instance: string, url: string): Promise<boolean> {
  const res = await evoFetch(`/webhook/set/${instance}`, {
    method: "POST",
    body: JSON.stringify({
      webhook: { enabled: true, url, webhookByEvents: false, webhookBase64: false, events: ["MESSAGES_UPSERT"] },
    }),
  });
  return res.ok;
}

export async function setInstanceSettings(instance: string): Promise<boolean> {
  const res = await evoFetch(`/settings/set/${instance}`, {
    method: "POST",
    body: JSON.stringify({ rejectCall: false, groupsIgnore: true, alwaysOnline: true, readMessages: false }),
  });
  return res.ok;
}

/**
 * Resolve which Evolution instance to send from.
 * Prefer the brand's instance; otherwise fall back to the first connected one
 * (so replies still work when the caller didn't pass a brand).
 */
export async function resolveSendInstance(brand?: CallCenterBrand | string | null): Promise<string | null> {
  if (!isEvolutionConfigured()) return null;
  const preferred = brandToInstance(brand);
  // A brand was specified -> send ONLY from that brand's own number. Never fall
  // back to another country's number (e.g. a Birdie/Melsya agent must not send
  // from the Egyptian/Sanad line). If its number isn't connected, fail.
  if (preferred) {
    return (await isInstanceOpen(preferred)) ? preferred : null;
  }
  // No brand specified -> use any connected instance.
  for (const instance of Object.values(BRAND_INSTANCE)) {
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

/** Send a text message through Evolution. `number` = digits with country code. */
export async function sendEvolutionText(
  instance: string,
  number: string,
  text: string,
): Promise<EvolutionSendResult> {
  const digits = String(number || "").replace(/\D/g, "");
  if (!digits) return { ok: false, wa_message_id: null, error: "Invalid number" };

  const res = await evoFetch(`/message/sendText/${instance}`, {
    method: "POST",
    body: JSON.stringify({ number: digits, text }),
  });

  if (!res.ok) {
    const { message, closed } = extractEvoError(res.json, res.status);
    if (closed) {
      // Socket dropped — nudge a reconnect so the monitor/next attempt recovers.
      void reconnectInstance(instance);
      return { ok: false, wa_message_id: null, error: NUMBER_UNSTABLE_MSG, status: 503 };
    }
    return { ok: false, wa_message_id: null, error: message, status: res.status };
  }
  return { ok: true, wa_message_id: extractMessageId(res.json) };
}

/** Send media (base64) through Evolution. */
export async function sendEvolutionMedia(
  instance: string,
  number: string,
  params: { mediaBase64: string; mimeType: string; filename?: string; caption?: string },
): Promise<EvolutionSendResult> {
  const digits = String(number || "").replace(/\D/g, "");
  if (!digits) return { ok: false, wa_message_id: null, error: "Invalid number" };

  const mediatype = params.mimeType.startsWith("image/")
    ? "image"
    : params.mimeType.startsWith("video/")
      ? "video"
      : params.mimeType.startsWith("audio/")
        ? "audio"
        : "document";

  const res = await evoFetch(`/message/sendMedia/${instance}`, {
    method: "POST",
    body: JSON.stringify({
      number: digits,
      mediatype,
      mimetype: params.mimeType,
      media: params.mediaBase64,
      fileName: params.filename || "attachment",
      caption: params.caption || undefined,
    }),
  });

  if (!res.ok) {
    const { message, closed } = extractEvoError(res.json, res.status);
    if (closed) {
      void reconnectInstance(instance);
      return { ok: false, wa_message_id: null, error: NUMBER_UNSTABLE_MSG, status: 503 };
    }
    return { ok: false, wa_message_id: null, error: message, status: res.status };
  }
  return { ok: true, wa_message_id: extractMessageId(res.json) };
}
