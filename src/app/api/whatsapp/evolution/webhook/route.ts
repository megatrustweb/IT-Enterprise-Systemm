import { NextRequest, NextResponse } from "next/server";
import { insertWhatsAppMessage, upsertWhatsAppConversation } from "@/lib/whatsapp-messages-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { captureMediaInBackground, mediaDescriptorFor } from "@/lib/whatsapp-media-capture";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type EvoMessage = {
  key?: { remoteJid?: string; fromMe?: boolean; id?: string };
  pushName?: string;
  message?: Record<string, unknown>;
  messageTimestamp?: number | string;
};

function extractText(message: Record<string, unknown> | undefined): string {
  if (!message) return "";
  if (typeof message.conversation === "string") return message.conversation;
  const ext = message.extendedTextMessage as { text?: string } | undefined;
  if (ext?.text) return ext.text;
  const img = message.imageMessage as { caption?: string } | undefined;
  if (img) return img.caption || "[صورة]";
  const vid = message.videoMessage as { caption?: string } | undefined;
  if (vid) return vid.caption || "[فيديو]";
  if (message.audioMessage) return "[رسالة صوتية]";
  if (message.documentMessage) return "[ملف]";
  if (message.stickerMessage) return "[ملصق]";
  if (message.locationMessage) return "[موقع]";
  return "";
}

async function handleUpsert(instance: string, data: EvoMessage) {
  const remoteJid = String(data.key?.remoteJid || "");
  // Ignore groups, status broadcasts, and our own outbound (already saved on send).
  if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid.includes("status@broadcast")) return;
  if (data.key?.fromMe) return;

  const rawPhone = remoteJid.replace(/@s\.whatsapp\.net$/i, "").replace(/@lid$/i, "");
  const customerPhone = normalizeWhatsAppPhone(rawPhone) || rawPhone.replace(/\D/g, "");
  if (!customerPhone) return;

  const body = extractText(data.message).trim() || "(no text)";
  const brand = normalizeCallCenterBrand(instance);
  const nowIso = new Date().toISOString();
  const media = mediaDescriptorFor(data.message);

  await insertWhatsAppMessage({
    customer_phone: customerPhone,
    body,
    direction: "inbound",
    status: "received",
    wa_message_id: data.key?.id ?? null,
    created_at: nowIso,
    brand,
    raw_payload: {
      source: "evolution",
      instance,
      pushName: data.pushName || null,
      // Recorded up front so the thread can show a placeholder immediately; the
      // download below flips `stored` once the bytes are safe.
      ...(media ? { media } : {}),
    },
  });

  // Pull the file down now — WhatsApp will not serve it forever.
  captureMediaInBackground(instance, data.key?.id, media);

  await upsertWhatsAppConversation({
    customer_phone: customerPhone,
    last_message: body,
    last_message_at: nowIso,
    incrementUnread: true,
    // Carry the number through: this is what scopes the conversation to a line
    // (and keeps the Birdie Tech Support inbox separate from the sales inboxes).
    instance,
  });
}

/** Evolution posts events here (configured via /webhook/set/{instance}). */
export async function POST(request: NextRequest) {
  try {
    const payload = (await request.json().catch(() => null)) as
      | { event?: string; instance?: string; data?: EvoMessage | EvoMessage[] }
      | null;

    if (!payload) return NextResponse.json({ ok: true, skipped: "no-body" });

    const event = String(payload.event || "").toLowerCase().replace(/_/g, ".");
    if (event && event !== "messages.upsert") {
      return NextResponse.json({ ok: true, skipped: event });
    }

    const instance = String(payload.instance || "").trim().toLowerCase();
    const items = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];

    for (const item of items) {
      try {
        await handleUpsert(instance, item);
      } catch (err) {
        console.warn("[Evolution webhook] item failed:", err instanceof Error ? err.message : err);
      }
    }

    return NextResponse.json({ ok: true, processed: items.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "webhook error";
    console.error("[Evolution webhook] error:", message);
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}
