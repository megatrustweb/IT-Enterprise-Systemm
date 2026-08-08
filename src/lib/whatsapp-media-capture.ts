/**
 * Capture WhatsApp media the moment it arrives.
 *
 * WhatsApp keeps media on its CDN for a couple of weeks and then drops it — we
 * lost ~9 GB of the support number's history that way before this existed. So an
 * attachment is downloaded as soon as its message is ingested, not lazily when an
 * agent happens to open the thread months later.
 *
 * Downloading is deliberately fire-and-forget: the webhook must acknowledge fast
 * or Evolution retries and we double-insert the message.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { fetchEvolutionMedia } from "@/lib/whatsapp-evolution";
import { storeMedia, findStoredMedia, extensionForMime } from "@/lib/whatsapp-media-store";

/** Message payload keys that carry an attachment, mapped to a short kind. */
const MEDIA_KEYS: Record<string, string> = {
  imageMessage: "image",
  videoMessage: "video",
  audioMessage: "audio",
  documentMessage: "document",
  documentWithCaptionMessage: "document",
  stickerMessage: "sticker",
};

export type MediaDescriptor = {
  kind: string;
  mimetype: string;
  filename?: string;
  /** Voice note rather than a music file — rendered as a bubble player. */
  voice?: boolean;
  /** Filled in once the bytes are on disk. */
  stored?: boolean;
};

/** What kind of attachment (if any) this Evolution message payload carries. */
export function mediaDescriptorFor(
  message: Record<string, unknown> | undefined,
): MediaDescriptor | null {
  if (!message) return null;

  for (const [key, kind] of Object.entries(MEDIA_KEYS)) {
    const node = message[key] as
      | { mimetype?: string; fileName?: string; ptt?: boolean }
      | undefined;
    if (!node) continue;
    return {
      kind,
      mimetype: String(node.mimetype || "").split(";")[0].trim() || "application/octet-stream",
      filename: node.fileName,
      voice: kind === "audio" ? Boolean(node.ptt) : undefined,
    };
  }
  return null;
}

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function capture(instance: string, waMessageId: string, descriptor: MediaDescriptor) {
  if (await findStoredMedia(instance, waMessageId)) return;

  const media = await fetchEvolutionMedia(instance, waMessageId);
  if (!media) {
    console.warn(`[media] could not fetch ${waMessageId} on ${instance} — WhatsApp may have dropped it`);
    return;
  }

  const buffer = Buffer.from(media.base64, "base64");
  const mimetype = media.mimetype || descriptor.mimetype;
  await storeMedia(instance, waMessageId, extensionForMime(mimetype), buffer);

  // Record what landed so the thread can render it without probing the disk.
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  const { data: rows } = await supabase
    .from("whatsapp_messages")
    .select("id, raw_payload")
    .eq("wa_message_id", waMessageId);

  for (const row of rows || []) {
    const raw = (row.raw_payload || {}) as Record<string, unknown>;
    raw.media = {
      ...descriptor,
      mimetype,
      filename: media.fileName || descriptor.filename,
      size: buffer.length,
      stored: true,
    };
    await supabase.from("whatsapp_messages").update({ raw_payload: raw }).eq("id", row.id);
  }
}

/** Kick off a capture without making the caller wait for it. */
export function captureMediaInBackground(
  instance: string,
  waMessageId: string | null | undefined,
  descriptor: MediaDescriptor | null,
) {
  if (!instance || !waMessageId || !descriptor) return;
  void capture(instance, waMessageId, descriptor).catch((err) => {
    console.warn("[media] capture failed:", err instanceof Error ? err.message : err);
  });
}
