/**
 * WhatsApp send DISPATCHER — one API for the rest of the app, two backends.
 *
 * Which backend is decided by WHATSAPP_PROVIDER:
 *   "cloud"     → official Meta Cloud API (whatsapp-cloud + cloud number registry)
 *   otherwise   → the legacy Evolution/Baileys layer (unchanged default)
 *
 * Keeping the default on Evolution means nothing changes until the switch is
 * flipped, so the migration can be staged and reversed instantly.
 */

import {
  resolveSendInstance,
  sendEvolutionText,
  sendEvolutionMedia,
  sendEvolutionAudio,
  isEvolutionConfigured,
} from "@/lib/whatsapp-evolution";
import {
  isCloudConfigured,
  sendCloudText,
  sendCloudTemplate,
  sendCloudMedia,
  sendCloudVoice,
  uploadCloudMedia,
  mediaTypeForMime,
  type CloudSendResult,
} from "@/lib/whatsapp-cloud";
import { resolveCloudSendNumber, hasCloudNumberForBrand } from "@/lib/whatsapp-cloud-numbers-db";

export type WhatsAppProvider = "cloud" | "evolution";

/**
 * Which backend a brand sends through — HYBRID by design:
 *   - Support (birdie_support) + Sanad stay on Evolution (unofficial), unchanged.
 *   - Birdie / Melsya / Moderation (all normalise to "birdie") + UAE go to the
 *     official Cloud API — but ONLY once the Cloud API is configured, so nothing
 *     breaks before the token + numbers are in place.
 * Override the cloud-side brands with WHATSAPP_CLOUD_BRANDS (default below).
 */
export function providerForBrand(brand?: string | null): WhatsAppProvider {
  if (!isCloudConfigured()) return "evolution"; // no official API yet → all unofficial
  const b = String(brand || "").toLowerCase();
  // The support line used to be pinned to Evolution, because that is where it
  // lived. It is not a property of support that it must be unofficial — it was
  // just the only option at the time, and the line has been dead since 29 August
  // precisely because that session could not be revived. When a Cloud number is
  // configured for support, use it; otherwise nothing changes.
  if (b === "birdie_support") {
    return hasCloudNumberForBrand("birdie_support") ? "cloud" : "evolution";
  }
  const cloudBrands = (process.env.WHATSAPP_CLOUD_BRANDS || "birdie,melsya,uae")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return cloudBrands.includes(b) ? "cloud" : "evolution";
}

/** True if EITHER backend is usable (used only for the "no number connected" message). */
export function isWhatsAppConfigured(): boolean {
  return isEvolutionConfigured() || isCloudConfigured();
}

export type SendTarget = {
  provider: WhatsAppProvider;
  /** Evolution instance name, or Meta Phone Number ID for cloud. */
  routeId: string;
  /** Stable key stored on the message for stickiness (instance name / cloud key). */
  numberKey: string;
};

/** Choose which number to send from for a brand (+ sticky per customer). */
export async function resolveWhatsAppSend(
  brand?: string | null,
  customerPhone?: string | null,
): Promise<SendTarget | null> {
  if (providerForBrand(brand) === "cloud") {
    const n = await resolveCloudSendNumber(brand, customerPhone);
    if (n) return { provider: "cloud", routeId: n.phone_number_id, numberKey: n.key };
    // No official number for this brand yet — fall back to Evolution so the
    // migration stays seamless (no failed sends before the numbers are added).
  }
  const instance = await resolveSendInstance(brand, customerPhone);
  return instance ? { provider: "evolution", routeId: instance, numberKey: instance } : null;
}

export type SendResult = CloudSendResult;

export async function sendWhatsAppText(
  target: SendTarget,
  to: string,
  text: string,
  replyToId?: string | null,
): Promise<SendResult> {
  return target.provider === "cloud"
    ? sendCloudText(target.routeId, to, text, replyToId)
    : sendEvolutionText(target.routeId, to, text, replyToId);
}

export async function sendWhatsAppMedia(
  target: SendTarget,
  to: string,
  params: { mediaBase64: string; mimeType: string; filename?: string; caption?: string; replyToId?: string | null },
): Promise<SendResult> {
  if (target.provider !== "cloud") {
    return sendEvolutionMedia(target.routeId, to, params);
  }
  // Cloud: upload the bytes to Meta first, then send by media id.
  const buffer = Buffer.from(params.mediaBase64, "base64");
  const type = mediaTypeForMime(params.mimeType);
  const up = await uploadCloudMedia(target.routeId, buffer, params.mimeType, params.filename || "attachment");
  if (!up.id) return { ok: false, wa_message_id: null, error: up.error || "media upload failed" };
  return sendCloudMedia(target.routeId, to, {
    mediaId: up.id,
    type,
    caption: params.caption,
    filename: params.filename,
    replyToId: params.replyToId,
  });
}

/**
 * Business-initiated TEMPLATE message — the official, ban-safe way to open a chat
 * with a brand-new number. Only works on the Cloud provider (Evolution has no
 * concept of approved templates).
 */
export async function sendWhatsAppTemplate(
  target: SendTarget,
  to: string,
  name: string,
  languageCode: string,
  components?: unknown[],
): Promise<SendResult> {
  if (target.provider !== "cloud") {
    return { ok: false, wa_message_id: null, error: "Templates require the official WhatsApp Cloud API" };
  }
  return sendCloudTemplate(target.routeId, to, name, languageCode, components);
}

export async function sendWhatsAppAudio(target: SendTarget, to: string, audioBase64: string): Promise<SendResult> {
  if (target.provider !== "cloud") {
    return sendEvolutionAudio(target.routeId, to, audioBase64);
  }
  const buffer = Buffer.from(audioBase64, "base64");
  const up = await uploadCloudMedia(target.routeId, buffer, "audio/ogg", "voice.ogg");
  if (!up.id) return { ok: false, wa_message_id: null, error: up.error || "audio upload failed" };
  return sendCloudVoice(target.routeId, to, up.id);
}
