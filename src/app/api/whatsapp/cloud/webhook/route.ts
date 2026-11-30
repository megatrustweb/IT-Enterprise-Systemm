import { NextRequest, NextResponse } from "next/server";
import { insertWhatsAppMessage, upsertWhatsAppConversation, updateMessageStatusByWaId, setMessageReaction } from "@/lib/whatsapp-messages-db";
import { pushNewMessageAlert } from "@/lib/whatsapp-push-alert";
import { storeMedia, extensionForMime } from "@/lib/whatsapp-media-store";
import {
  cloudConfig,
  verifyCloudSignature,
  parseCloudWebhook,
  downloadCloudMedia,
  platformFromReferral,
  type ParsedInbound,
} from "@/lib/whatsapp-cloud";
import { getCloudNumberByPhoneNumberId } from "@/lib/whatsapp-cloud-numbers-db";
import { autoDistributeInbound, setSourcePlatform, captureLeadName } from "@/lib/customer-owners-db";
import { notACustomer } from "@/lib/whatsapp-not-a-customer";
import { isReEngagementFailure, retryAsTemplate } from "@/lib/whatsapp-reengage-retry";
import { attributeCampaignReply } from "@/lib/campaign-attribution";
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
function captureCloudMedia(numberKey: string, m: ParsedInbound, phoneNumberId: string) {
  if (!m.media || !m.waMessageId) return;
  const { media, waMessageId } = m;
  void (async () => {
    try {
      // Meta will only hand the bytes to a token scoped to the business that
      // owns this number, so say which number it arrived on.
      const file = await downloadCloudMedia(media.id, phoneNumberId);
      if (!file) return;
      await storeMedia(numberKey, waMessageId, extensionForMime(file.mime), file.buffer);
    } catch {
      /* best effort — the placeholder text still shows */
    }
  })();
}

async function handleInbound(m: ParsedInbound) {
  const number = await getCloudNumberByPhoneNumberId(m.phoneNumberId);
  // Unknown number = not one of ours; ignore rather than mis-file it. Say so,
  // though: a message silently dropped here is indistinguishable from a message
  // Meta never sent, and the two need completely different fixes.
  if (!number) {
    console.warn(
      `[Cloud webhook] DROPPED inbound for unknown phone_number_id=${m.phoneNumberId} ` +
        `from=${m.from || "?"} — add it in the numbers admin to accept it`,
    );
    return;
  }

  const customerPhone = String(m.from || "").replace(/\D/g, "");
  if (!customerPhone) return;
  // A REACTION is an emoji on an existing message, not a new chat bubble. Pin it on
  // the target message and stop — otherwise the chat fills with junk "[reaction]" rows.
  if (m.reaction?.messageId) {
    await setMessageReaction(m.reaction.messageId, m.reaction.emoji);
    return;
  }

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
      ...(m.contextId ? { context: { id: m.contextId } } : {}),
      ...(m.location ? { location: m.location } : {}),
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

  if (m.media) captureCloudMedia(number.key, m, number.phone_number_id);

  await upsertWhatsAppConversation({
    customer_phone: customerPhone,
    last_message: body,
    last_message_at: m.timestampIso,
    incrementUnread: true,
    isGroup: false,
    instance: number.key,
    direction: "inbound",
  });

  // Auto-distribute a brand-new (unowned) conversation EQUALLY across the sales
  // Call Center (Birdie/Melsya) + Moderation — managers excluded. Existing owners
  // are never changed. Scoped to the sales product brands this number carries.
  // Same guard as the Evolution path: a service sender is stored and shown, but
  // never becomes somebody's lead.
  const robot = notACustomer(customerPhone, body);
  if (robot) {
    console.info(
      `[Cloud webhook] not distributing ${customerPhone} on ${number.key}: ${robot.reason}`,
    );
  }
  if (!robot && ["birdie", "melsya"].includes(String(number.brand).toLowerCase())) {
    // Distribute this lead: an explicit per-number agent list wins (e.g. Melysa → منة +
    // hand-picked Birdie girls); otherwise brand-scoped (Birdie → Birdie agents).
    await autoDistributeInbound(customerPhone, {
      brand: String(number.brand).toLowerCase(),
      agentUsernames: number.distribute_to,
      // This number's own turn, not a counter shared with every other line.
      line: number.key,
    });
  }
  // Capture the customer's WhatsApp profile NAME Meta sends → leads show by name, not
  // a bare number (also stamps first-inbound time for the response-time report).
  await captureLeadName(customerPhone, m.pushName);
  // If this number came from a campaign, tag the conversation with the campaign
  // name (inbox badge). Assignment above already ran, so this only tags.
  await attributeCampaignReply(customerPhone);

  // Click-to-WhatsApp ad attribution: Meta tells us (in the first message) which
  // Facebook/Instagram ad drove this lead — store the platform + ad details so the
  // inbox can badge it and we can see which campaign performs best. First-touch.
  if (m.referral) {
    await setSourcePlatform(customerPhone, platformFromReferral(m.referral), m.referral);
  }

  // Wake the owning agent's phone.
  pushNewMessageAlert({ instance: number.key, customerPhone, pushName: m.pushName || null, body });
}

/** POST — inbound messages + delivery/read receipts from Meta. */
export async function POST(req: NextRequest) {
  try {
    const raw = await req.text();
    const signature = req.headers.get("x-hub-signature-256");

    // Which number Meta is talking about, read before anything can reject the
    // body. A webhook that drops traffic without a word cannot be debugged: a
    // number we were told to expect and never saw looked identical to a number
    // nobody had written to, and that cost a day of guessing.
    const seenPhoneIds = Array.from(
      new Set((raw.match(/"phone_number_id"\s*:\s*"(\d+)"/g) || []).map((m) => m.replace(/\D/g, ""))),
    );

    if (!verifyCloudSignature(raw, signature)) {
      console.warn(
        `[Cloud webhook] REJECTED bad signature — ${raw.length} bytes, ` +
          `phone_number_id=${seenPhoneIds.join(",") || "none"}, ` +
          `signature_header=${signature ? "present" : "MISSING"}`,
      );
      return NextResponse.json({ ok: false, error: "bad signature" }, { status: 401 });
    }

    const payload = JSON.parse(raw);
    const { messages, statuses } = parseCloudWebhook(payload);

    console.info(
      `[Cloud webhook] accepted phone_number_id=${seenPhoneIds.join(",") || "none"} ` +
        `messages=${messages.length} statuses=${statuses.length}`,
    );

    for (const s of statuses) {
      // A `failed` status is the ONLY place Meta tells us WHY a message wasn't delivered
      // (payment/eligibility, marketing throttling, not-on-WhatsApp, …). Log it loudly.
      if (s.status === "failed") {
        console.warn(
          `[Cloud webhook] message FAILED wa=${s.waMessageId} to=${s.recipient || "?"} ` +
            `code=${s.errorCode ?? "?"} title="${s.errorTitle || ""}" detail="${s.errorDetail || ""}"`,
        );
      }
      try {
        await updateMessageStatusByWaId(s.waMessageId, s.status, {
          code: s.errorCode,
          title: s.errorTitle,
          detail: s.errorDetail,
        });
      } catch {
        /* best effort */
      }

      // Outside the 24h window is the one failure we can still act on: the same
      // message goes back out as an approved template. Ordered after the status
      // write so the original is already marked failed, and logged either way —
      // a silent "nothing happened" is the problem this replaces.
      if (s.status === "failed" && isReEngagementFailure(s.errorCode)) {
        const outcome = await retryAsTemplate(s.waMessageId);
        if (outcome.sent) {
          console.info(
            `[Cloud webhook] re-engagement retry SENT to=${outcome.phone} wa=${outcome.waMessageId}`,
          );
        } else {
          console.info(`[Cloud webhook] re-engagement retry skipped — ${outcome.reason}`);
        }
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
