import { NextRequest, NextResponse } from "next/server";
import { insertWhatsAppMessage, upsertWhatsAppConversation, updateMessageStatusByWaId } from "@/lib/whatsapp-messages-db";
import { pushNewMessageAlert } from "@/lib/whatsapp-push-alert";
import { storeMedia, extensionForMime } from "@/lib/whatsapp-media-store";
import {
  cloudConfig,
  verifyCloudSignature,
  parseCloudWebhook,
  downloadCloudMedia,
  type ParsedInbound,
} from "@/lib/whatsapp-cloud";
import { getCloudNumberByPhoneNumberId } from "@/lib/whatsapp-cloud-numbers-db";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET — Meta's webhook verification handshake. When you paste this URL into the
 * App's WhatsApp webhook config, Meta calls it with a challenge to echo back.
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  const { verifyToken } = cloudConfig();
  if (mode === "subscribe" && verifyToken && token === verifyToken) {
    return new NextResponse(challenge || "", { status: 200 });
  }
  return new NextResponse("forbidden", { status: 403 });
}

/** Download an inbound media file in the background and keep it locally. */
function captureCloudMedia(numberKey: string, m: ParsedInbound) {
  if (!m.media || !m.waMessageId) return;
  const { media, waMessageId } = m;
  void (async () => {
    try {
      const file = await downloadCloudMedia(media.id);
      if (!file) return;
      await storeMedia(numberKey, waMessageId, extensionForMime(file.mime), file.buffer);
    } catch {
      /* best effort — the placeholder text still shows */
    }
  })();
}

async function handleInbound(m: ParsedInbound) {
  const number = await getCloudNumberByPhoneNumberId(m.phoneNumberId);
  // Unknown number = not one of ours; ignore rather than mis-file it.
  if (!number) return;

  const customerPhone = String(m.from || "").replace(/\D/g, "");
  if (!customerPhone) return;
  const body = m.text.trim() || "(no text)";

  const result = await insertWhatsAppMessage({
    customer_phone: customerPhone,
    body,
    direction: "inbound",
    status: "received",
    wa_message_id: m.waMessageId,
    created_at: m.timestampIso,
    // Stored as a JSON label; "melsya"/"uae" are valid product lines beyond the
    // legacy sanad/birdie enum, so cast past the narrow CallCenterBrand type.
    brand: number.brand as unknown as CallCenterBrand,
    raw_payload: {
      source: "cloud",
      instance: number.key,
      pushName: m.pushName || null,
      ...(m.media
        ? {
            media: {
              kind: m.media.type,
              mimetype: m.media.mime,
              filename: m.media.filename,
              cloud_media_id: m.media.id,
              stored: true,
            },
          }
        : {}),
    },
  });

  if ((result as { duplicate?: boolean })?.duplicate) return;

  if (m.media) captureCloudMedia(number.key, m);

  await upsertWhatsAppConversation({
    customer_phone: customerPhone,
    last_message: body,
    last_message_at: m.timestampIso,
    incrementUnread: true,
    isGroup: false,
    instance: number.key,
  });

  // Wake the owning agent's phone.
  pushNewMessageAlert({ instance: number.key, customerPhone, pushName: m.pushName || null, body });
}

/** POST — inbound messages + delivery/read receipts from Meta. */
export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    const signature = req.headers.get("x-hub-signature-256");
    if (!verifyCloudSignature(raw, signature)) {
      return NextResponse.json({ ok: false, error: "bad signature" }, { status: 401 });
    }

    const payload = JSON.parse(raw);
    const { messages, statuses } = parseCloudWebhook(payload);

    for (const s of statuses) {
      try {
        await updateMessageStatusByWaId(s.waMessageId, s.status);
      } catch {
        /* best effort */
      }
    }

    for (const m of messages) {
      try {
        await handleInbound(m);
      } catch (err) {
        console.warn("[Cloud webhook] inbound failed:", err instanceof Error ? err.message : err);
      }
    }

    return NextResponse.json({ ok: true, messages: messages.length, statuses: statuses.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "webhook error";
    console.error("[Cloud webhook] error:", message);
    // Always 200 so Meta doesn't disable the webhook on a transient error.
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}
