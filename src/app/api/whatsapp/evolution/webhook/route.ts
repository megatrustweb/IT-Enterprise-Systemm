import { NextRequest, NextResponse } from "next/server";
import { insertWhatsAppMessage, upsertWhatsAppConversation, updateMessageStatusByWaId } from "@/lib/whatsapp-messages-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { captureMediaInBackground, mediaDescriptorFor } from "@/lib/whatsapp-media-capture";
import { pushNewMessageAlert } from "@/lib/whatsapp-push-alert";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type EvoMessage = {
  key?: { remoteJid?: string; fromMe?: boolean; id?: string };
  pushName?: string;
  message?: Record<string, unknown>;
  messageTimestamp?: number | string;
};

/** Shape of a messages.update item (delivery/read receipt). */
type StatusUpdate = {
  keyId?: string;
  messageId?: string;
  key?: { id?: string };
  status?: string;
  update?: { status?: string };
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
  // Status broadcasts are noise; drop them. Groups ARE kept now, but land in the
  // separate Groups tab (is_group) so they never clutter the individual chats.
  if (!remoteJid || remoteJid.includes("status@broadcast")) return;
  const isGroup = remoteJid.endsWith("@g.us");

  // fromMe = the business sent it. We capture these too (a reply typed on the
  // phone, or an auto-responder) so the thread stays complete no matter where
  // the reply came from. Messages the system itself sent were already saved on
  // send with the same wa_message_id, so insertWhatsAppMessage dedups them — no
  // duplicates. The remoteJid is the CUSTOMER either way (sender for inbound,
  // recipient for outbound); for a group it is the group id.
  const outbound = Boolean(data.key?.fromMe);

  const rawPhone = remoteJid.replace(/@s\.whatsapp\.net$/i, "").replace(/@lid$/i, "").replace(/@g\.us$/i, "");
  const customerPhone = isGroup
    ? rawPhone.replace(/\D/g, "")
    : normalizeWhatsAppPhone(rawPhone) || rawPhone.replace(/\D/g, "");
  if (!customerPhone) return;

  const body = extractText(data.message).trim() || "(no text)";
  const brand = normalizeCallCenterBrand(instance);
  const nowIso = new Date().toISOString();
  // Skip auto-downloading group media (a busy group would fill the disk); it is
  // still fetched on demand when an agent opens the message.
  const media = isGroup ? mediaDescriptorFor(data.message) : mediaDescriptorFor(data.message);

  const result = await insertWhatsAppMessage({
    customer_phone: customerPhone,
    body,
    direction: outbound ? "outbound" : "inbound",
    status: outbound ? "sent" : "received",
    wa_message_id: data.key?.id ?? null,
    created_at: nowIso,
    brand,
    raw_payload: {
      source: "evolution",
      instance,
      pushName: data.pushName || null,
      ...(isGroup ? { jid: remoteJid, jid_kind: "group" } : {}),
      // Flag replies that came from outside the system (phone / auto-responder)
      // so the UI can mark them if wanted; system sends are deduped out entirely.
      ...(outbound ? { external: true } : {}),
      ...(media ? { media } : {}),
    },
  });

  // Nothing new (the system already recorded this send) — don't touch the
  // conversation again or re-download media.
  if ((result as { duplicate?: boolean })?.duplicate) return;

  // Pull the file down now — WhatsApp will not serve it forever. Skip for groups
  // (on-demand fetch keeps group media off the disk unless someone opens it).
  if (!isGroup) captureMediaInBackground(instance, data.key?.id, media);

  await upsertWhatsAppConversation({
    customer_phone: customerPhone,
    last_message: body,
    last_message_at: nowIso,
    // Our own reply shouldn't mark the conversation unread for the team.
    incrementUnread: !outbound,
    isGroup,
    // Carry the number through: this is what scopes the conversation to a line
    // (and keeps the Birdie Tech Support inbox separate from the sales inboxes).
    instance,
  });

  // Wake the agents' phones with a push notification — only for a new INBOUND
  // customer message (not our own replies, not groups, not duplicates).
  if (!outbound && !isGroup) {
    pushNewMessageAlert({ instance, customerPhone, pushName: data.pushName || null, body });
  }
}

/** Evolution posts events here (configured via /webhook/set/{instance}). */
export async function POST(request: NextRequest) {
  try {
    const payload = (await request.json().catch(() => null)) as
      | { event?: string; instance?: string; data?: EvoMessage | EvoMessage[] }
      | null;

    if (!payload) return NextResponse.json({ ok: true, skipped: "no-body" });

    const event = String(payload.event || "").toLowerCase().replace(/_/g, ".");
    const instance = String(payload.instance || "").trim().toLowerCase();
    const items = Array.isArray(payload.data) ? payload.data : payload.data ? [payload.data] : [];

    // Delivery receipts: WhatsApp reports when our sent message is delivered (✓✓)
    // and read (blue). Advance the stored status so the UI can show the ticks.
    if (event === "messages.update" || event === "messages.edit") {
      let updated = 0;
      for (const raw of items as StatusUpdate[]) {
        const waId = raw.keyId || raw.key?.id || raw.messageId || null;
        const status = raw.status || raw.update?.status || null;
        if (waId && status) {
          try {
            await updateMessageStatusByWaId(String(waId), String(status));
            updated++;
          } catch {
            /* best effort */
          }
        }
      }
      return NextResponse.json({ ok: true, statusUpdated: updated });
    }

    if (event && event !== "messages.upsert") {
      return NextResponse.json({ ok: true, skipped: event });
    }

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
