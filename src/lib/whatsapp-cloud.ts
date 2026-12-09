/**
 * Official WhatsApp Business Platform — Cloud API (Meta / Graph API).
 *
 * This is the OFFICIAL replacement for the unofficial Evolution/Baileys layer.
 * Numbers live on Meta's servers (no phone, no QR, no disconnects), each
 * identified by a Phone Number ID under a WhatsApp Business Account (WABA).
 *
 * One access token (a Business System-User token) drives every number in the
 * SAME Meta business. Ours are spread across more than one business, and a
 * System-User token is scoped to the business that issued it — so a number can
 * be perfectly healthy and still answer "Object does not exist, cannot be loaded
 * due to missing permissions" to the shared token. Each number may therefore
 * carry its own `access_token` (see whatsapp-cloud-numbers-db); the shared one
 * is the fallback, so numbers that already work are untouched.
 *
 * Inbound arrives on a single webhook and is fanned out by the phone_number_id
 * in each event's metadata.
 *
 * Secrets (in .env):
 *   WHATSAPP_CLOUD_ACCESS_TOKEN  — permanent System-User token
 *   WHATSAPP_CLOUD_APP_SECRET    — app secret, to verify webhook signatures
 *   WHATSAPP_CLOUD_VERIFY_TOKEN  — arbitrary string we choose for webhook setup
 *   WHATSAPP_GRAPH_VERSION       — e.g. v21.0 (optional; sensible default)
 */

import crypto from "node:crypto";

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v21.0";
const GRAPH_BASE = `https://graph.facebook.com/${GRAPH_VERSION}`;

export function cloudConfig() {
  return {
    token: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() || "",
    appSecret: process.env.WHATSAPP_CLOUD_APP_SECRET?.trim() || "",
    verifyToken: process.env.WHATSAPP_CLOUD_VERIFY_TOKEN?.trim() || "",
  };
}

/**
 * The token for a given number, or the shared one. Looked up lazily and never
 * allowed to throw: if the config cannot be read we fall back rather than fail
 * a send.
 */
async function tokenFor(phoneNumberId?: string | null): Promise<string | null> {
  const id = String(phoneNumberId || "").trim();
  if (!id) return null;
  try {
    const { tokenForPhoneNumberId } = await import("@/lib/whatsapp-cloud-numbers-db");
    return await tokenForPhoneNumberId(id);
  } catch {
    return null;
  }
}

async function tokenForWaba(wabaId?: string | null): Promise<string | null> {
  const id = String(wabaId || "").trim();
  if (!id) return null;
  try {
    const { tokenForWabaId } = await import("@/lib/whatsapp-cloud-numbers-db");
    return await tokenForWabaId(id);
  } catch {
    return null;
  }
}

export function isCloudConfigured(): boolean {
  return Boolean(cloudConfig().token);
}

type GraphResult = { ok: boolean; status: number; json: Record<string, unknown> | null };

async function graphFetch(
  path: string,
  init?: RequestInit,
  tokenOverride?: string | null,
): Promise<GraphResult> {
  const token = (tokenOverride || "").trim() || cloudConfig().token;
  if (!token) return { ok: false, status: 500, json: { error: { message: "WHATSAPP_CLOUD_ACCESS_TOKEN not set" } } };
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.headers || {}) },
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { ok: res.ok, status: res.status, json };
}

/** Pull the human-readable error out of a Graph error body. */
function graphError(json: Record<string, unknown> | null, status: number): string {
  const err = json?.error as { message?: string; error_data?: { details?: string } } | undefined;
  return err?.error_data?.details || err?.message || `WhatsApp Cloud error (${status})`;
}

export type CloudSendResult = { ok: boolean; wa_message_id: string | null; error?: string; status?: number };

function messageIdFrom(json: Record<string, unknown> | null): string | null {
  const messages = json?.messages as Array<{ id?: string }> | undefined;
  return messages?.[0]?.id ?? null;
}

async function postMessage(phoneNumberId: string, payload: Record<string, unknown>): Promise<CloudSendResult> {
  const res = await graphFetch(`/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
  }, await tokenFor(phoneNumberId));
  if (!res.ok) return { ok: false, wa_message_id: null, error: graphError(res.json, res.status), status: res.status };
  return { ok: true, wa_message_id: messageIdFrom(res.json) };
}

const toDigits = (n: string) => String(n || "").replace(/\D/g, "");

/**
 * Free-form text — allowed only inside the 24h customer-service window.
 * `replyToId` (a received wa message id) makes it a WhatsApp quoted reply.
 */
export async function sendCloudText(
  phoneNumberId: string,
  to: string,
  body: string,
  replyToId?: string | null,
): Promise<CloudSendResult> {
  const digits = toDigits(to);
  if (!digits) return { ok: false, wa_message_id: null, error: "Invalid number" };
  return postMessage(phoneNumberId, {
    to: digits,
    type: "text",
    text: { preview_url: false, body },
    ...(replyToId ? { context: { message_id: replyToId } } : {}),
  });
}

/**
 * Business-initiated message — the ONLY way to open a chat with someone outside
 * the 24h window (e.g. a brand-new customer). `name`/`languageCode` must match a
 * template already APPROVED in the WABA. `components` fills the template's
 * variables (see Meta docs). This is what replaces the old "cold send".
 */
export async function sendCloudTemplate(
  phoneNumberId: string,
  to: string,
  name: string,
  languageCode: string,
  components?: unknown[],
): Promise<CloudSendResult> {
  const digits = toDigits(to);
  if (!digits) return { ok: false, wa_message_id: null, error: "Invalid number" };
  return postMessage(phoneNumberId, {
    to: digits,
    type: "template",
    template: { name, language: { code: languageCode }, ...(components?.length ? { components } : {}) },
  });
}

export type CloudMediaType = "image" | "video" | "audio" | "document" | "sticker";

export function mediaTypeForMime(mime: string): CloudMediaType {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

/** Upload a media buffer to Meta and get a reusable media id. */
export async function uploadCloudMedia(
  phoneNumberId: string,
  buffer: Buffer,
  mime: string,
  filename = "attachment",
): Promise<{ id: string | null; error?: string }> {
  const token = (await tokenFor(phoneNumberId)) || cloudConfig().token;
  if (!token) return { id: null, error: "not configured" };
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", mime);
  form.append("file", new Blob([new Uint8Array(buffer)], { type: mime }), filename);
  const res = await fetch(`${GRAPH_BASE}/${phoneNumberId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as { id?: string } | null;
  if (!res.ok || !json?.id) return { id: null, error: graphError(json as Record<string, unknown> | null, res.status) };
  return { id: json.id };
}

/** Send media by an uploaded media id (upload first with uploadCloudMedia). */
export async function sendCloudMedia(
  phoneNumberId: string,
  to: string,
  params: { mediaId: string; type: CloudMediaType; caption?: string; filename?: string; replyToId?: string | null },
): Promise<CloudSendResult> {
  const digits = toDigits(to);
  if (!digits) return { ok: false, wa_message_id: null, error: "Invalid number" };
  const media: Record<string, unknown> = { id: params.mediaId };
  // Only image/video/document accept a caption; document also keeps a filename.
  if (params.caption && params.type !== "audio") media.caption = params.caption;
  if (params.type === "document" && params.filename) media.filename = params.filename;
  return postMessage(phoneNumberId, {
    to: digits,
    type: params.type,
    [params.type]: media,
    ...(params.replyToId ? { context: { message_id: params.replyToId } } : {}),
  });
}

/** Send a recorded voice note (audio). Cloud API plays audio/ogg (opus) as PTT. */
export async function sendCloudVoice(phoneNumberId: string, to: string, mediaId: string): Promise<CloudSendResult> {
  return sendCloudMedia(phoneNumberId, to, { mediaId, type: "audio" });
}

/** Resolve a received media id to a temporary download URL, then fetch the bytes. */
export async function downloadCloudMedia(
  mediaId: string,
  /** The number the media arrived on — decides which token can read it. */
  phoneNumberId?: string | null,
): Promise<{ buffer: Buffer; mime: string } | null> {
  const token = (await tokenFor(phoneNumberId)) || cloudConfig().token;
  if (!token || !mediaId) return null;
  const meta = await graphFetch(`/${mediaId}`, undefined, token);
  const url = (meta.json as { url?: string } | null)?.url;
  const mime = String((meta.json as { mime_type?: string } | null)?.mime_type || "application/octet-stream");
  if (!url) return null;
  const bin = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!bin.ok) return null;
  const buffer = Buffer.from(await bin.arrayBuffer());
  return { buffer, mime };
}

export type CloudNumberInfo = {
  ok: boolean;
  display_phone_number: string | null;
  verified_name: string | null;
  quality_rating: string | null; // GREEN | YELLOW | RED | UNKNOWN
  code_verification_status: string | null;
  error?: string;
};

/** Live health/identity for a number — powers the status card in the UI. */
export async function getCloudNumberInfo(phoneNumberId: string): Promise<CloudNumberInfo> {
  const res = await graphFetch(
    `/${phoneNumberId}?fields=verified_name,display_phone_number,quality_rating,code_verification_status`,
    undefined,
    await tokenFor(phoneNumberId),
  );
  if (!res.ok) {
    return {
      ok: false,
      display_phone_number: null,
      verified_name: null,
      quality_rating: null,
      code_verification_status: null,
      error: graphError(res.json, res.status),
    };
  }
  const j = res.json as Record<string, string> | null;
  return {
    ok: true,
    display_phone_number: j?.display_phone_number ?? null,
    verified_name: j?.verified_name ?? null,
    quality_rating: j?.quality_rating ?? null,
    code_verification_status: j?.code_verification_status ?? null,
  };
}

/**
 * React to a message with an emoji; an empty emoji takes our reaction back. A
 * reaction is a message like any other to Meta, so the 24-hour window applies.
 * (Meta offers no way to EDIT a message sent through the API, only reactions.)
 */
export async function sendCloudReaction(
  phoneNumberId: string,
  to: string,
  messageId: string,
  emoji: string,
): Promise<CloudSendResult> {
  const digits = toDigits(to);
  if (!digits || !messageId) return { ok: false, wa_message_id: null, error: "Invalid number" };
  return postMessage(phoneNumberId, {
    to: digits,
    type: "reaction",
    reaction: { message_id: messageId, emoji },
  });
}

/** Mark an inbound message as read (blue ticks on the customer's side). */
export async function markCloudRead(phoneNumberId: string, waMessageId: string): Promise<boolean> {
  const res = await graphFetch(`/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: waMessageId }),
  }, await tokenFor(phoneNumberId));
  return res.ok;
}

/* ------------------------------ Templates ------------------------------ */

export type CloudTemplate = {
  name: string;
  language: string;
  status: string; // APPROVED | PENDING | REJECTED | ...
  category: string; // MARKETING | UTILITY | AUTHENTICATION
  bodyText: string;
  /** Number of {{n}} placeholders in the body — how many variables to fill. */
  varCount: number;
};

/** Count the {{1}}..{{n}} placeholders a template body expects. */
function bodyVarCount(text: string): number {
  const nums = [...String(text || "").matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

/** List the message templates on a WABA (used to pick one for business-initiated sends). */
export async function listCloudTemplates(wabaId: string): Promise<CloudTemplate[]> {
  if (!wabaId) return [];
  const res = await graphFetch(
    `/${wabaId}/message_templates?fields=name,status,category,language,components&limit=200`,
    undefined,
    await tokenForWaba(wabaId),
  );
  const data = (res.json as { data?: Array<Record<string, unknown>> } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data.map((tpl) => {
    const components = (tpl.components as Array<{ type?: string; text?: string }>) || [];
    const body = components.find((c) => String(c.type).toUpperCase() === "BODY");
    const bodyText = String(body?.text || "");
    return {
      name: String(tpl.name || ""),
      language: String(tpl.language || ""),
      status: String(tpl.status || ""),
      category: String(tpl.category || ""),
      bodyText,
      varCount: bodyVarCount(bodyText),
    };
  });
}

/** Build a Cloud template `components` array from an ordered list of body variables. */
export function buildTemplateComponents(bodyParams: string[]): unknown[] {
  if (!bodyParams.length) return [];
  return [
    {
      type: "body",
      parameters: bodyParams.map((text) => ({ type: "text", text: String(text ?? "") })),
    },
  ];
}

/**
 * Build a CAROUSEL template's send `components`: the message BODY (ordered vars)
 * plus a CAROUSEL with one entry per card. Each card fills its own IMAGE header
 * (by Meta media id, or a public https link) and its BODY variable (the caption).
 * The card's button is a static URL in the approved template, so it needs no
 * per-send parameter. Card order must match the approved template's cards.
 */
export function buildCarouselComponents(
  bodyParams: string[],
  cards: Array<{ image: string; caption: string }>,
): unknown[] {
  const comps: unknown[] = [];
  if (bodyParams.length) {
    comps.push({ type: "body", parameters: bodyParams.map((text) => ({ type: "text", text: String(text ?? "") })) });
  }
  comps.push({
    type: "carousel",
    cards: cards.map((c, i) => {
      const img = String(c.image || "");
      const image = /^https?:\/\//i.test(img) ? { link: img } : { id: img };
      return {
        card_index: i,
        components: [
          { type: "header", parameters: [{ type: "image", image }] },
          { type: "body", parameters: [{ type: "text", text: String(c.caption ?? "") }] },
        ],
      };
    }),
  });
  return comps;
}

/* ------------------------------ Webhook ------------------------------ */

/**
 * Verify Meta's webhook signature (X-Hub-Signature-256: sha256=...).
 *
 * More than one Meta APP can deliver to this endpoint, and each signs with its
 * OWN secret. Numbers onboarded under the "Test" app are signed with one; the
 * ones under "MegaChat" with another. Checking a single secret silently rejects
 * everything from the other app — the log fills with "bad signature" for a
 * number that looks perfectly healthy in Meta's dashboard, which is exactly how
 * a day went missing on number 006.
 *
 * So every configured secret is tried. The comparison stays constant-time, and
 * a request that matches none is still refused.
 */
export function verifyCloudSignature(rawBody: string, signatureHeader: string | null): boolean {
  const secrets = [
    cloudConfig().appSecret,
    (process.env.MEGACHAT_APP_SECRET || "").trim(),
  ].filter(Boolean) as string[];

  if (!secrets.length) return false; // fail-closed: no secret configured -> refuse
  if (!signatureHeader) return false;

  const given = Buffer.from(signatureHeader);
  for (const secret of secrets) {
    const expected = Buffer.from(
      "sha256=" + crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex"),
    );
    try {
      if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return true;
    } catch {
      /* length mismatch or malformed header — try the next secret */
    }
  }
  return false;
}

/**
 * Click-to-WhatsApp (CTWA) ad attribution. Meta attaches this to the FIRST inbound
 * message when the customer arrived by tapping a Facebook / Instagram "Send message
 * on WhatsApp" ad — so we learn which ad/platform drove the lead, for free.
 */
export type CloudReferral = {
  source_url?: string;
  source_type?: string; // "ad" | "post"
  source_id?: string;
  headline?: string;
  body?: string;
  media_type?: string;
  image_url?: string;
  video_url?: string;
  thumbnail_url?: string;
  ctwa_clid?: string;
};

/** Best-effort platform from a CTWA referral. FB/IG only — TikTok/Snapchat aren't Meta. */
export function platformFromReferral(ref: CloudReferral | null | undefined): "facebook" | "instagram" | null {
  if (!ref) return null;
  const url = String(ref.source_url || "").toLowerCase();
  if (url.includes("instagram") || url.includes("ig.me") || url.includes("//ig.") || url.includes(".ig.")) return "instagram";
  // Any other CTWA referral is a Meta ad — Facebook is the safe default.
  return "facebook";
}

export type ParsedInbound = {
  phoneNumberId: string;
  from: string; // customer digits
  pushName: string | null;
  waMessageId: string | null;
  timestampIso: string;
  text: string;
  media: { id: string; type: CloudMediaType; mime: string; filename?: string; caption?: string } | null;
  /** Present only when the customer came from a Facebook/Instagram CTWA ad. */
  referral: CloudReferral | null;
  /** The wa id this message quoted (customer replied to one of our messages). */
  contextId: string | null;
  /** Present only when the customer reacted to a message (emoji + target wa id). */
  reaction: { emoji: string; messageId: string } | null;
  /** Present only when the customer shared a WhatsApp location pin. */
  location: { latitude: number; longitude: number; name?: string; address?: string } | null;
};

export type ParsedStatus = {
  waMessageId: string;
  status: string;
  recipient?: string;
  /** On `failed`, Meta's reason — so we know WHY a message wasn't delivered. */
  errorCode?: number;
  errorTitle?: string;
  errorDetail?: string;
};

/** Extract inbound messages + delivery statuses from a webhook payload. */
export function parseCloudWebhook(payload: unknown): { messages: ParsedInbound[]; statuses: ParsedStatus[] } {
  const messages: ParsedInbound[] = [];
  const statuses: ParsedStatus[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return { messages, statuses };

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as { value?: Record<string, unknown> })?.value;
      if (!value) continue;
      const phoneNumberId = String((value.metadata as { phone_number_id?: string } | undefined)?.phone_number_id || "");
      const contacts = (value.contacts as Array<{ profile?: { name?: string }; wa_id?: string }>) || [];
      const nameByWaId = new Map<string, string>();
      for (const c of contacts) if (c.wa_id) nameByWaId.set(c.wa_id, c.profile?.name || "");

      for (const m of (value.messages as Array<Record<string, unknown>>) || []) {
        const from = String(m.from || "");
        const type = String(m.type || "text");
        const tsSec = Number(m.timestamp || 0);
        const parsed: ParsedInbound = {
          phoneNumberId,
          from,
          pushName: nameByWaId.get(from) || null,
          waMessageId: (m.id as string) ?? null,
          timestampIso: tsSec ? new Date(tsSec * 1000).toISOString() : new Date().toISOString(),
          text: "",
          media: null,
          referral: (m.referral as CloudReferral | undefined) ?? null,
          contextId: (m.context as { id?: string } | undefined)?.id ?? null,
          location: null,
          reaction: null,
        };
        if (type === "text") {
          parsed.text = String((m.text as { body?: string } | undefined)?.body || "");
        } else if (
          type === "image" ||
          type === "video" ||
          type === "audio" ||
          type === "document" ||
          type === "sticker"
        ) {
          const mm = m[type] as { id?: string; mime_type?: string; caption?: string; filename?: string } | undefined;
          if (mm?.id) {
            parsed.media = {
              id: mm.id,
              type: type as CloudMediaType,
              mime: String(mm.mime_type || (type === "sticker" ? "image/webp" : "application/octet-stream")),
              filename: mm.filename,
              caption: mm.caption,
            };
            parsed.text =
              mm.caption ||
              (type === "image"
                ? "[صورة]"
                : type === "video"
                  ? "[فيديو]"
                  : type === "audio"
                    ? "[رسالة صوتية]"
                    : type === "sticker"
                      ? "[استيكر]"
                      : "[ملف]");
          }
        } else if (type === "button" || type === "interactive") {
          const b = (m.button as { text?: string } | undefined)?.text;
          const i = (m.interactive as { button_reply?: { title?: string }; list_reply?: { title?: string } } | undefined);
          parsed.text = b || i?.button_reply?.title || i?.list_reply?.title || "[رد تفاعلي]";
        } else if (type === "location") {
          const loc = m.location as
            | { latitude?: number; longitude?: number; name?: string; address?: string }
            | undefined;
          const lat = Number(loc?.latitude);
          const lng = Number(loc?.longitude);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            parsed.location = { latitude: lat, longitude: lng, name: loc?.name, address: loc?.address };
            // Keep a human label; the clickable map link is built from the coords in the UI.
            parsed.text = loc?.name || loc?.address || "[موقع]";
          } else {
            parsed.text = "[موقع]";
          }
        } else if (type === "reaction") {
          // A reaction is NOT a chat message — it is an emoji attached to an existing
          // message. Capture it so the webhook can pin it on the target bubble.
          const r = m.reaction as { message_id?: string; emoji?: string } | undefined;
          parsed.reaction = {
            emoji: String(r?.emoji || ""),
            messageId: String(r?.message_id || ""),
          };
          parsed.text = String(r?.emoji || "");
        } else {
          parsed.text = `[${type}]`;
        }
        messages.push(parsed);
      }

      for (const s of (value.statuses as Array<Record<string, unknown>>) || []) {
        const id = String(s.id || "");
        const status = String(s.status || ""); // sent | delivered | read | failed
        if (!id || !status) continue;
        const err = Array.isArray(s.errors) ? (s.errors[0] as Record<string, unknown> | undefined) : undefined;
        const errData = err?.error_data as { details?: string } | undefined;
        statuses.push({
          waMessageId: id,
          status,
          recipient: s.recipient_id ? String(s.recipient_id) : undefined,
          errorCode: err?.code != null ? Number(err.code) : undefined,
          errorTitle: err?.title ? String(err.title) : undefined,
          errorDetail: errData?.details ? String(errData.details) : err?.message ? String(err.message) : undefined,
        });
      }
    }
  }
  return { messages, statuses };
}
