import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "@/lib/safe-compare";
import { insertWhatsAppMessage, upsertWhatsAppConversation, updateMessageStatusByWaId, setConversationNameIfEmpty, setMessageReaction, setAgentReaction, applyMessageEdit } from "@/lib/whatsapp-messages-db";
import { fetchGroupSubject } from "@/lib/whatsapp-evolution";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { normalizeCallCenterBrand, type CallCenterBrand } from "@/lib/call-center-workspaces";
import { evolutionLine, evolutionLineAgents } from "@/lib/whatsapp-evolution-lines";
import { notACustomer } from "@/lib/whatsapp-not-a-customer";
import { autoDistributeInbound, captureLeadName, setSourcePlatform } from "@/lib/customer-owners-db";
import { ensureCaseForInbound } from "@/lib/support-cases";
import { resolveCustomerPhoneFromLid } from "@/lib/whatsapp-lid-mapping";
import { captureMediaInBackground, mediaDescriptorFor } from "@/lib/whatsapp-media-capture";
import { pushNewMessageAlert } from "@/lib/whatsapp-push-alert";
import { isSupportInstance, SUPPORT_DEFAULT_AGENT } from "@/lib/whatsapp-support";
import { autoCatchOwner, nextSupportAgent } from "@/lib/customer-owners-db";
import { attributeCampaignReply } from "@/lib/campaign-attribution";
import { ensureOdooLeadForWhatsApp, ensureOdooSupportTicket, ensureSanadLeadForWhatsApp } from "@/lib/odoo";
import { recordCsatReply } from "@/lib/support-csat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type EvoMessage = {
  key?: { remoteJid?: string; fromMe?: boolean; id?: string };
  pushName?: string;
  message?: Record<string, unknown>;
  messageTimestamp?: number | string;
  /** Evolution lifts the message's contextInfo here (quoted reply, ad, forward). */
  contextInfo?: Record<string, unknown>;
};

/** Shape of a messages.update item (delivery/read receipt). */
type StatusUpdate = {
  keyId?: string;
  messageId?: string;
  key?: { id?: string };
  status?: string;
  update?: { status?: string };
};

/** Meta's click-to-WhatsApp ad referral, as Baileys nests it on the first message. */
type AdReferral = {
  title?: string;
  body?: string;
  sourceType?: string;
  sourceId?: string;
  sourceUrl?: string;
  ctwaClid?: string;
};

/**
 * Click-to-WhatsApp ads land on a Baileys-linked number the same way they land
 * on Cloud API — Meta attaches the ad's info to the first message — except Cloud
 * delivers it as a separate top-level `referral` field while Baileys nests it
 * under contextInfo.externalAdReply on whichever message type the customer sent.
 */
function extractAdReferral(message: Record<string, unknown> | undefined): AdReferral | null {
  if (!message) return null;
  const holders = [
    message.extendedTextMessage,
    message.imageMessage,
    message.videoMessage,
    message.documentMessage,
    message.audioMessage,
    message.stickerMessage,
  ];
  for (const holder of holders) {
    const ctx = (holder as { contextInfo?: { externalAdReply?: AdReferral } } | undefined)?.contextInfo;
    if (ctx?.externalAdReply) return ctx.externalAdReply;
  }
  return null;
}

/** Facebook/Instagram only — the same rule the Cloud API side uses (platformFromReferral). */
function platformFromAdReferral(ad: AdReferral): "facebook" | "instagram" {
  const url = String(ad.sourceUrl || "").toLowerCase();
  if (url.includes("instagram") || url.includes("ig.me") || url.includes("//ig.") || url.includes(".ig.")) return "instagram";
  return "facebook";
}

/**
 * The automatic greeting the line's own phone sends (WhatsApp Business "greeting
 * message") a few seconds after a customer writes. It reaches us as a fromMe
 * message like any reply typed on the phone, and an outbound message zeroes the
 * unread badge — so every new support chat landed already "read" before anyone
 * had seen it (144 greetings in the week to 24 Nov 2026, median 3 s after the
 * customer's message). It is not an answer, so it must leave the badge alone.
 *
 * Matched on the opening words of the two greetings in use, compared without
 * tashkeel, hamza forms, emoji or punctuation. If the greeting text on the phone
 * is ever changed, add its opening words here.
 */
const AUTO_GREETING_OPENINGS = [
  "اهلا بك في الدعم الفني لشركه بيردي",
  "اهلا بك في بيردي خبراء الداش كام",
];

function normalizeForGreeting(text: string): string {
  return String(text || "")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[^ء-ي٠-٩a-zA-Z0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

function isAutoGreeting(text: string): boolean {
  const t = normalizeForGreeting(text);
  return Boolean(t) && AUTO_GREETING_OPENINGS.some((g) => t.startsWith(g));
}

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

/**
 * A WhatsApp reply (the customer long-presses a message and answers it) carries
 * the quoted message's id in contextInfo.stanzaId. It was never read, so the
 * thread showed the answer with no sign of what it answered. Evolution lifts
 * contextInfo to the top of the event; older events keep it inside the message
 * type, so both places are checked. A short preview of the quoted text is kept
 * too, for when the original is not loaded in the thread.
 */
function quotedContext(data: EvoMessage): { id: string; body?: string } | null {
  const holders: unknown[] = [data.contextInfo];
  for (const v of Object.values(data.message || {})) {
    if (v && typeof v === "object") holders.push((v as { contextInfo?: unknown }).contextInfo);
  }
  for (const h of holders) {
    const ctx = h as { stanzaId?: unknown; quotedMessage?: Record<string, unknown> } | undefined;
    const id = typeof ctx?.stanzaId === "string" ? ctx.stanzaId.trim().slice(0, 128) : "";
    if (!id) continue;
    const text = extractText(ctx?.quotedMessage).trim();
    const body = text.length > 200 ? `${text.slice(0, 200)}…` : text;
    return body ? { id, body } : { id };
  }
  return null;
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

  /**
   * A reaction (❤️ 👍 …) is not a chat message: it is an emoji on the message it
   * points at, which is how the Cloud webhook already stores it. Saved as its own
   * row it became a bubble reading "تفاعل: ❤️" (about a thousand a month), bumped
   * the unread count, raised a "new message" alert and, on the support line,
   * opened a ticket. Ours (fromMe: sent from the system or the line's phone) and
   * the customer's are kept apart, the way WhatsApp shows both.
   */
  const reactionMsg = data.message?.reactionMessage as { key?: { id?: string }; text?: string } | undefined;
  if (reactionMsg?.key?.id) {
    const target = String(reactionMsg.key.id);
    const emoji = String(reactionMsg.text || "");
    if (outbound) await setAgentReaction(target, emoji, null).catch(() => null);
    else await setMessageReaction(target, emoji).catch(() => null);
    return;
  }

  const rawPhone = remoteJid.replace(/@s\.whatsapp\.net$/i, "").replace(/@lid$/i, "").replace(/@g\.us$/i, "");
  let customerPhone = isGroup
    ? rawPhone.replace(/\D/g, "")
    : normalizeWhatsAppPhone(rawPhone) || rawPhone.replace(/\D/g, "");
  if (!customerPhone) return;

  /**
   * WhatsApp has started addressing chats by an opaque @lid instead of the phone
   * number. Evolution swaps it for the number when WhatsApp supplies one, and the
   * container is patched to ask Baileys when it does not — but some accounts have
   * no resolvable number at all, and then the lid arrives here in its place.
   *
   * A lid is not a customer to us. Every join in this system is on the phone:
   * the thread, the owner, the lead, the purchase history. So one more lookup is
   * tried (a mapping we learned from an earlier outbound), and if that fails the
   * message is still stored, still shown and still assigned to an agent — an
   * unassigned lead is worse than an awkward one — but it is marked
   * `unidentified` so these can be found and merged once the line is re-linked
   * and real numbers start arriving.
   */
  const addressedByLid = !isGroup && /@lid$/i.test(remoteJid);
  let unidentified = false;
  if (addressedByLid) {
    // resolveCustomerPhoneFromLid returns { data, error } — a lookup RESULT, not
    // the phone itself. Using the result object directly as the phone used to
    // store the literal string "[object Object]" as customer_phone every time a
    // mapping WAS actually found, which is worse than staying unidentified: an
    // unreachable "customer" that can never be messaged back.
    const resolved = await resolveCustomerPhoneFromLid(remoteJid).catch(() => null);
    const mapped = resolved?.data?.customer_phone || null;
    if (mapped) {
      customerPhone = mapped;
    } else {
      unidentified = true;
      console.warn(
        `[Evolution webhook] inbound on ${instance} from an unresolvable @lid ` +
          `(${remoteJid}, pushName="${data.pushName || ""}") — stored, shown, not assigned`,
      );
    }
  }

  const body = extractText(data.message).trim() || "(no text)";
  /**
   * The line's own brand wins over anything inferred from its name.
   *
   * normalizeCallCenterBrand maps Melysa onto the Birdie workspace, which is
   * right for which inbox a conversation appears in and wrong for who owns the
   * lead: a Melysa number's customers belong to the Melysa agents, not to all
   * thirteen Birdie ones. Configured lines say so for themselves.
   */
  const line = evolutionLine(instance);
  const brand = (line?.brand || normalizeCallCenterBrand(instance)) as string;
  const nowIso = new Date().toISOString();
  /**
   * Baileys/Evolution always sends the message's real send time in
   * messageTimestamp (unix seconds, occasionally as a string) — it was never
   * read, so every message on this line got stamped with the server's own
   * insert time instead. Harmless when delivery is instant, but a message
   * stuck behind a flaky WhatsApp session (see the Bad-MAC decrypt-retry
   * logs on this instance) would arrive late and still look brand new
   * instead of showing how old it actually is.
   *
   * last_message_at on the conversation deliberately stays `nowIso`: that
   * field drives "does this need the agent's attention right now", and a
   * long-delayed message becoming visible for the first time genuinely does
   * — only the message's own displayed timestamp should reflect when it was
   * truly sent.
   */
  const rawTimestamp = data.messageTimestamp;
  const timestampMs = rawTimestamp != null ? Number(rawTimestamp) * 1000 : NaN;
  const messageIso = Number.isFinite(timestampMs) && timestampMs > 0 ? new Date(timestampMs).toISOString() : nowIso;
  // Skip auto-downloading group media (a busy group would fill the disk); it is
  // still fetched on demand when an agent opens the message.
  const media = isGroup ? mediaDescriptorFor(data.message) : mediaDescriptorFor(data.message);

  const quote = quotedContext(data);

  const result = await insertWhatsAppMessage({
    customer_phone: customerPhone,
    body,
    direction: outbound ? "outbound" : "inbound",
    status: outbound ? "sent" : "received",
    wa_message_id: data.key?.id ?? null,
    created_at: messageIso,
    // Stored as a JSON label. "melsya"/"uae" are real product lines beyond the
    // narrow CallCenterBrand enum, so cast past it — the same way the Cloud
    // webhook does for the same reason.
    brand: brand as unknown as CallCenterBrand,
    raw_payload: {
      source: "evolution",
      instance,
      pushName: data.pushName || null,
      // Kept so a future timestamp gap is auditable straight from the DB
      // instead of inferred from logs — the raw value Evolution/Baileys sent.
      ...(rawTimestamp != null ? { messageTimestamp: rawTimestamp } : {}),
      // The inbox shows this one by display name only: WhatsApp gave us no number.
      ...(unidentified ? { unidentified: true, lid: remoteJid } : {}),
      ...(isGroup ? { jid: remoteJid, jid_kind: "group" } : {}),
      // Flag replies that came from outside the system (phone / auto-responder)
      // so the UI can mark them if wanted; system sends are deduped out entirely.
      ...(outbound ? { external: true } : {}),
      ...(media ? { media } : {}),
      // The message this one replies to (shown as the quoted strip in the thread).
      ...(quote ? { context: quote } : {}),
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
    // ...but the phone's automatic greeting is not a reply: leave the badge alone.
    keepUnread: outbound && isAutoGreeting(body),
    isGroup,
    direction: outbound ? "outbound" : "inbound",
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
    /**
     * Hand a brand-new sales conversation to an agent, exactly as the Cloud API
     * side does. This was missing here entirely: a number linked through
     * Evolution appeared in the inbox owned by nobody, so it sat there unless a
     * manager happened to look. autoDistributeInbound never moves an existing
     * owner, so a returning customer stays with the agent they know.
     *
     * A chat we could not identify is distributed TOO, by explicit decision: a
     * lead sitting unassigned is worse than a lead an agent has to work by name
     * until the line is re-linked. Those rows are keyed on the lid rather than a
     * phone, so each one carries `unidentified` on its messages and can be found
     * and merged later — see the lid note above.
     */
    // A robot is not a lead. Stored and shown either way — just never assigned,
    // so nobody is handed a customer they can never close. See whatsapp-not-a-customer.
    const robot = notACustomer(customerPhone, body);
    if (robot) {
      console.info(
        `[Evolution webhook] not distributing ${customerPhone} on ${instance}: ${robot.reason}`,
      );
    }
    if (!robot && !isSupportInstance(instance) && ["birdie", "melsya"].includes(brand)) {
      // An explicit per-line list wins over the brand, exactly as it does on the
      // Cloud side: a number can belong to a brand and still be worked by three
      // named people rather than by everyone that brand employs.
      await autoDistributeInbound(customerPhone, {
        brand,
        agentUsernames: evolutionLineAgents(instance) || undefined,
        // This line's own turn, not a counter shared with every other line.
        line: instance,
      }).catch(() => null);
      await captureLeadName(customerPhone, data.pushName || null).catch(() => null);
      await attributeCampaignReply(customerPhone).catch(() => null);

      // Click-to-WhatsApp ad attribution, first-touch (setSourcePlatform only ever
      // writes once) — a lead with no ad referral stays "Other" exactly as before,
      // which is what a direct message to the number should look like.
      const adReferral = extractAdReferral(data.message);
      if (adReferral) {
        await setSourcePlatform(customerPhone, platformFromAdReferral(adReferral), adReferral).catch(() => null);
      }
    }
    // Auto-catch UNASSIGNED support chats, round-robinned across the support team.
    // autoCatchOwner never overrides an existing owner, so assigned chats are safe.
    if (isSupportInstance(instance)) {
      // A lone "1-5" right after we closed a ticket is a satisfaction rating, not
      // a new question — record it, thank the customer, and stop here so it never
      // reopens/append a ticket or fires a "new message" alert.
      if (/^[1-5]$/.test(body)) {
        const rated = await recordCsatReply(customerPhone, Number(body)).catch(() => false);
        if (rated) return;
      }
      // MC-SUP-01: every message on the support line lands on a CASE — opened on first
      // contact (or after Solved), back to In Progress from No Answer — and the case
      // owner (online, not on break, by the manager's distribution mode) owns the chat.
      const supportCase = await ensureCaseForInbound(customerPhone, data.pushName || null, instance).catch((err) => {
        console.warn("[Evolution webhook] support case failed:", err instanceof Error ? err.message : err);
        return null;
      });
      if (!supportCase) {
        const supportAgent = await nextSupportAgent().catch(() => ({ username: SUPPORT_DEFAULT_AGENT, name: null }));
        void autoCatchOwner(customerPhone, supportAgent.username, supportAgent.name, instance).catch(() => null);
      }
      // After-sales support line → open/append an Odoo Help Desk ticket for this
      // customer (linked to their unified partner record). Background + safe.
      // No automatic reply to the customer any more (owner, 28 Nov 2026): the only
      // automatic message on the support line is the one sent when sales hands a
      // customer over (handoff-support). Agents greet everyone else themselves.
      void ensureOdooSupportTicket({ phone: customerPhone, name: data.pushName || null, message: body }).catch(() => null);
    } else if (brand) {
      // Sales line (NOT the tech-support number). Push a normal sales Lead into
      // Odoo. Routing to Technical Support is a deliberate "تحويل للدعم" action
      // an agent takes from the UI — never inferred from the message text.
      if (brand === "sanad") {
        // Sanad (charity): upsert the customer's Sanad lead (team 5) AND log the
        // WhatsApp message onto it, so the chat thread lives inside the lead.
        void ensureSanadLeadForWhatsApp({ phone: customerPhone, name: data.pushName || null, message: body });
      } else {
        // Fully background + idempotent (dedups by phone in Odoo). Mismon/Iboria
        // ride Melsya's brand for team routing, but must carry their own name
        // tag instead of being mislabeled "ميلسيا".
        const productLine = instance === "mismon" || instance === "iboria" ? instance : brand;
        void ensureOdooLeadForWhatsApp({ phone: customerPhone, name: data.pushName || null, brand, productLine, message: body });
      }
      // If this reply is to a campaign message, tag it "from campaign X" and
      // auto-distribute the new number (round-robin) to moderation + sales.
      void attributeCampaignReply(customerPhone);
    }
    pushNewMessageAlert({ instance, customerPhone, pushName: data.pushName || null, body });
  }
}

/**
 * A full-history batch (event MESSAGES_SET), delivered after a number with
 * syncFullHistory links — the moderation backup lines. Stored QUIETLY: the whole
 * point is to bring a number's existing conversations into the inbox, not to raise
 * alerts, bump unread, open Odoo leads or re-run campaign attribution the way a live
 * inbound does. Idempotent — insertWhatsAppMessage dedups by wa_message_id, so a
 * re-sync (or overlapping batches) never doubles a message.
 *
 * Scoped to moderation lines on purpose: a batch on any other line is ignored rather
 * than bulk-assigning a pile of strangers to an owner. Each stored thread is pinned
 * to the line's own moderator (autoCatchOwner never overrides an existing owner), so
 * the history lands in exactly her inbox, tied to this number.
 */
async function handleHistorySet(instance: string, items: EvoMessage[]): Promise<number> {
  if (!items.length) return 0;
  const line = evolutionLine(instance);
  if (!line?.moderation) return 0;
  const brand = (line.brand || normalizeCallCenterBrand(instance)) as string;
  const owner = (evolutionLineAgents(instance) || [])[0] || null;

  // Newest message per customer, so the conversation's last_message_at is the real
  // tail of the thread rather than whichever history row happened to arrive last.
  const latest = new Map<string, { body: string; at: string; outbound: boolean }>();
  let stored = 0;

  for (const data of items) {
    const remoteJid = String(data.key?.remoteJid || "");
    if (!remoteJid || remoteJid.includes("status@broadcast") || remoteJid.endsWith("@g.us")) continue;
    // A @lid with no resolvable number cannot be joined to a customer — skip in bulk.
    if (/@lid$/i.test(remoteJid)) continue;
    const rawPhone = remoteJid.replace(/@s\.whatsapp\.net$/i, "");
    const customerPhone = normalizeWhatsAppPhone(rawPhone) || rawPhone.replace(/\D/g, "");
    if (!customerPhone) continue;

    const outbound = Boolean(data.key?.fromMe);
    const body = extractText(data.message).trim() || "(no text)";
    const ts = data.messageTimestamp != null ? Number(data.messageTimestamp) * 1000 : NaN;
    const messageIso = Number.isFinite(ts) && ts > 0 ? new Date(ts).toISOString() : new Date().toISOString();
    const media = mediaDescriptorFor(data.message);

    const result = await insertWhatsAppMessage({
      customer_phone: customerPhone,
      body,
      direction: outbound ? "outbound" : "inbound",
      status: outbound ? "sent" : "received",
      wa_message_id: data.key?.id ?? null,
      created_at: messageIso,
      brand: brand as unknown as CallCenterBrand,
      raw_payload: {
        source: "evolution",
        instance,
        history: true,
        pushName: data.pushName || null,
        ...(data.messageTimestamp != null ? { messageTimestamp: data.messageTimestamp } : {}),
        ...(media ? { media } : {}),
      },
    }).catch(() => null);
    if (!result || (result as { duplicate?: boolean })?.duplicate) continue;
    stored++;

    const prev = latest.get(customerPhone);
    if (!prev || prev.at < messageIso) latest.set(customerPhone, { body, at: messageIso, outbound });
  }

  // One quiet conversation upsert per customer (its newest message), then pin the
  // thread to this line's moderator so it shows in her inbox.
  for (const [customerPhone, tail] of latest) {
    await upsertWhatsAppConversation({
      customer_phone: customerPhone,
      last_message: tail.body,
      last_message_at: tail.at,
      incrementUnread: false,
      keepUnread: true,
      isGroup: false,
      direction: tail.outbound ? "outbound" : "inbound",
      instance,
    }).catch(() => null);
    if (owner) await autoCatchOwner(customerPhone, owner, null, instance).catch(() => null);
  }
  return stored;
}

/**
 * Evolution posts events here (configured via /webhook/set/{instance}).
 *
 * Authenticated with EVOLUTION_WEBHOOK_TOKEN, sent as the `x-evolution-token`
 * header that /webhook/set registers alongside the URL. There is no session and
 * no signature to lean on: Evolution is a container, not a browser, and this
 * endpoint WRITES — an unauthenticated POST here would plant a fabricated
 * customer message, open a conversation and hand the lead to an agent. So the
 * check refuses when the secret is absent too, rather than falling open.
 */
export async function POST(request: NextRequest) {
  const expected = (process.env.EVOLUTION_WEBHOOK_TOKEN || "").trim();
  const offered = String(request.headers.get("x-evolution-token") || "");
  if (!expected || !safeEqual(offered, expected)) {
    console.warn("[Evolution webhook] REJECTED: bad or missing x-evolution-token");
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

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

    /**
     * An edited message (the customer's, or one changed on the line's own phone).
     * Evolution sends edits only as this event, never as an upsert, and only to a
     * webhook subscribed to MESSAGES_EDITED. The item is WhatsApp's protocol
     * message: the key of the ORIGINAL message, and its new content.
     */
    if (event === "messages.edited") {
      let edited = 0;
      for (const raw of items as unknown as { key?: { id?: string; fromMe?: boolean }; editedMessage?: Record<string, unknown> }[]) {
        const id = raw?.key?.id;
        const text = extractText(raw?.editedMessage).trim();
        if (!id || !text) continue;
        const res = await applyMessageEdit(String(id), text, { by: raw?.key?.fromMe ? null : "customer" }).catch(() => null);
        if (res?.ok) edited++;
      }
      return NextResponse.json({ ok: true, edited });
    }

    /**
     * A full-history batch after a sync (moderation backup lines). The payload is
     * either an array of messages or an object with a `messages` array, depending
     * on the Evolution build — accept both.
     */
    if (event === "messages.set") {
      const batch = Array.isArray(payload.data)
        ? (payload.data as EvoMessage[])
        : Array.isArray((payload.data as { messages?: EvoMessage[] } | null)?.messages)
          ? ((payload.data as { messages: EvoMessage[] }).messages)
          : [];
      const stored = await handleHistorySet(instance, batch).catch((err) => {
        console.warn("[Evolution webhook] history set failed:", err instanceof Error ? err.message : err);
        return 0;
      });
      return NextResponse.json({ ok: true, historyStored: stored });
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
