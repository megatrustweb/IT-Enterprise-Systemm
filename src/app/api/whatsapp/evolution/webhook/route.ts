import { NextRequest, NextResponse } from "next/server";
import { insertWhatsAppMessage, upsertWhatsAppConversation, updateMessageStatusByWaId, setConversationNameIfEmpty } from "@/lib/whatsapp-messages-db";
import { fetchGroupSubject } from "@/lib/whatsapp-evolution";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { captureMediaInBackground, mediaDescriptorFor } from "@/lib/whatsapp-media-capture";
import { pushNewMessageAlert } from "@/lib/whatsapp-push-alert";
import { isSupportInstance, SUPPORT_DEFAULT_AGENT } from "@/lib/whatsapp-support";
import { autoCatchOwner } from "@/lib/customer-owners-db";
import { attributeCampaignReply } from "@/lib/campaign-attribution";
import { ensureOdooLeadForWhatsApp, ensureOdooSupportTicket, ensureSanadLeadForWhatsApp } from "@/lib/odoo";
import { sendSupportText } from "@/lib/whatsapp-support-send";
import { recordCsatReply } from "@/lib/support-csat";
import { handoffToSupport, SUPPORT_HANDOFF_KEYWORDS } from "@/lib/support-handoff";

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

function extractText(message: Record<string, unknown> | undefined, depth = 0): string {
  if (!message || depth > 5) return "";
  if (typeof message.conversation === "string") return message.conversation;
  const ext = message.extendedTextMessage as { text?: string } | undefined;
  if (ext?.text) return ext.text;
  const img = message.imageMessage as { caption?: string } | undefined;
  if (img) return img.caption || "[صورة]";
  const vid = message.videoMessage as { caption?: string } | undefined;
  if (vid) return vid.caption || "[فيديو]";
  if (message.audioMessage) return "[رسالة صوتية]";
  const doc = message.documentMessage as { caption?: string; fileName?: string } | undefined;
  if (doc) return doc.caption || (doc.fileName ? `[ملف] ${doc.fileName}` : "[ملف]");
  if (message.stickerMessage) return "[ملصق]";

  // Reactions (❤️ 👍 …) — very common in groups; previously showed "(no text)".
  const reaction = message.reactionMessage as { text?: string } | undefined;
  if (reaction) return reaction.text ? `تفاعل: ${reaction.text}` : "[تفاعل]";

  // Shared contacts and polls.
  const contact = message.contactMessage as { displayName?: string } | undefined;
  if (contact) return contact.displayName ? `[جهة اتصال] ${contact.displayName}` : "[جهة اتصال]";
  if (message.contactsArrayMessage) return "[جهات اتصال]";
  const poll = (message.pollCreationMessage ||
    message.pollCreationMessageV2 ||
    message.pollCreationMessageV3) as { name?: string } | undefined;
  if (poll) return poll.name ? `[استطلاع] ${poll.name}` : "[استطلاع]";

  const loc = message.locationMessage as
    | { degreesLatitude?: number; degreesLongitude?: number; name?: string; address?: string }
    | undefined;
  if (loc && (loc.degreesLatitude != null || loc.degreesLongitude != null)) {
    const label = String(loc.name || loc.address || "").trim();
    const link = `https://www.google.com/maps?q=${loc.degreesLatitude},${loc.degreesLongitude}`;
    return `📍 ${label ? `${label} — ` : ""}${link}`;
  }
  if (message.locationMessage) return "[موقع]";

  // Envelope types that nest the real message (disappearing, view-once, video
  // replies, edits …) — unwrap and recurse so we describe the inner content.
  const wrappers = [
    "ephemeralMessage",
    "viewOnceMessage",
    "viewOnceMessageV2",
    "viewOnceMessageV2Extension",
    "documentWithCaptionMessage",
    "associatedChildMessage",
    "editedMessage",
  ] as const;
  for (const w of wrappers) {
    const inner = (message[w] as { message?: Record<string, unknown> } | undefined)?.message;
    if (inner) {
      const nested = extractText(inner, depth + 1);
      if (nested) return nested;
    }
  }

  // Button / list replies.
  const btn = message.buttonsResponseMessage as { selectedDisplayText?: string } | undefined;
  if (btn?.selectedDisplayText) return btn.selectedDisplayText;
  const list = message.listResponseMessage as { title?: string } | undefined;
  if (list?.title) return list.title;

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

  const convoResult = await upsertWhatsAppConversation({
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

  // A group message carries only the sender's pushName, never the group's own
  // name. When we still have no name for the group, fetch its subject from
  // Evolution once and store it — so the inbox shows "طلبيات بيردي" not a raw id.
  if (isGroup) {
    const convoRow = (convoResult as { data?: { customer_name?: string | null } | null } | null)?.data;
    if (convoRow && !convoRow.customer_name) {
      void fetchGroupSubject(instance, remoteJid)
        .then((subject) => (subject ? setConversationNameIfEmpty(customerPhone, instance, subject) : null))
        .catch(() => null);
    }
  }

  // Wake the agents' phones with a push notification — only for a new INBOUND
  // customer message (not our own replies, not groups, not duplicates).
  if (!outbound && !isGroup) {
    // Auto-catch UNASSIGNED support chats to the default support agent (Karim).
    // autoCatchOwner never overrides an existing owner, so assigned chats are safe.
    if (isSupportInstance(instance)) {
      // A lone "1-5" right after we closed a ticket is a satisfaction rating, not
      // a new question — record it, thank the customer, and stop here so it never
      // reopens/append a ticket or fires a "new message" alert.
      if (/^[1-5]$/.test(body)) {
        const rated = await recordCsatReply(customerPhone, Number(body)).catch(() => false);
        if (rated) return;
      }
      void autoCatchOwner(customerPhone, SUPPORT_DEFAULT_AGENT).catch(() => null);
      // After-sales support line → open/append an Odoo Help Desk ticket for this
      // customer (linked to their unified partner record). Background + safe.
      // On a NEW ticket, auto-acknowledge with the ticket number + SLA promise.
      void ensureOdooSupportTicket({ phone: customerPhone, name: data.pushName || null, message: body })
        .then((res) => {
          if (res?.created) {
            void sendSupportText(
              customerPhone,
              `أهلاً بك 👋 استلمنا رسالتك وفتحنا لك تذكرة دعم${res.number ? ` رقم ${res.number}` : ""}.\n` +
                `فريق الدعم الفني هيرد عليك في أقرب وقت (خلال ساعتين). شكراً لتواصلك 🌹`,
              { agentId: "support-bot" },
            );
          }
        })
        .catch(() => null);
    } else if (brand) {
      // Sales line (NOT the tech-support number). If the customer is actually
      // asking for TECHNICAL SUPPORT (keywords), route them to the support
      // department immediately — open a ticket, hand the chat to support, close
      // the sales opportunity. Otherwise, push a normal sales Lead into Odoo.
      if (SUPPORT_HANDOFF_KEYWORDS.test(body)) {
        void handoffToSupport({ phone: customerPhone, name: data.pushName || null, message: body })
          .then((res) => {
            if (res?.created) {
              void sendSupportText(
                customerPhone,
                `تم تحويلك لإدارة الدعم الفني 🛠️${res.number ? ` — تذكرتك رقم ${res.number}` : ""}.\n` +
                  `فريق الدعم هيرد عليك في أقرب وقت. شكراً لتواصلك 🌹`,
                { agentId: "support-bot" },
              );
            }
          })
          .catch(() => null);
      } else if (brand === "sanad") {
        // Sanad (charity): upsert the customer's Sanad lead (team 5) AND log the
        // WhatsApp message onto it, so the chat thread lives inside the lead.
        void ensureSanadLeadForWhatsApp({ phone: customerPhone, name: data.pushName || null, message: body });
      } else {
        // Fully background + idempotent (dedups by phone in Odoo).
        void ensureOdooLeadForWhatsApp({ phone: customerPhone, name: data.pushName || null, brand, message: body });
      }
      // If this reply is to a campaign message, tag it "from campaign X" and
      // auto-distribute the new number (round-robin) to moderation + sales.
      void attributeCampaignReply(customerPhone);
    }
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
