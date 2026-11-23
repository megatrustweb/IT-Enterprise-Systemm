import { NextResponse, type NextRequest } from "next/server";
import { isValidCronKey } from "@/lib/cron-key";
import { readSession } from "@/lib/session";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { resolveWhatsAppSend, sendWhatsAppText, sendWhatsAppTemplate } from "@/lib/whatsapp-send";
import { isReplyOnlyInstance } from "@/lib/whatsapp-evolution";
import { lastInboundLineFor } from "@/lib/whatsapp-messages-db";
import { checkReplyOnlyAllowed } from "@/lib/whatsapp-reply-only-gate";
import { buildTemplateComponents, buildCarouselComponents } from "@/lib/whatsapp-cloud";
import { checkSendAllowed, randomSendDelayMs, sleep, type RateLimitConfig } from "@/lib/whatsapp-rate-limit";
import { getOptInStatus } from "@/lib/whatsapp-optin";
import { renderTemplate } from "@/lib/whatsapp-template";
import {
  bumpCampaignCounts,
  finishIfDone,
  getRunningCampaigns,
  markRecipient,
  nextPendingRecipients,
} from "@/lib/whatsapp-campaigns-db";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Keep a tick short enough to finish within the cron minute.
const MAX_PER_TICK_PER_CAMPAIGN = 2;

/**
 * Cron processor: for each running campaign, send a small paced batch this tick.
 * Every send is gated by the rate limiter (warm-up + hourly/daily caps) and the
 * opt-in gate, with a random human-like delay between messages.
 */
async function process() {
  const campaigns = await getRunningCampaigns();
  const summary: Array<{ id: string; sent: number; blocked: string | null }> = [];

  for (const campaign of campaigns) {
    const brand = campaign.brand ? normalizeCallCenterBrand(campaign.brand) : null;
    // Template campaigns carry a marker; they send an APPROVED template instead of
    // free-form text, and skip the opt-in gate (business-initiated is allowed cold).
    let tpl: {
      name: string;
      lang: string;
      carousel?: { body: string[]; cards: Array<{ id: string; cap: string }> };
    } | null = null;
    if (typeof campaign.template === "string" && campaign.template.startsWith("@@TPL@@")) {
      try {
        const p = JSON.parse(campaign.template.slice("@@TPL@@".length));
        tpl = { name: String(p.name), lang: String(p.lang || "ar") };
        if (p.carousel && Array.isArray(p.carousel.cards)) {
          tpl.carousel = {
            body: Array.isArray(p.carousel.body) ? p.carousel.body.map((v: unknown) => String(v ?? "")) : [],
            cards: p.carousel.cards.map((c: { id?: string; cap?: string }) => ({
              id: String(c.id || ""),
              cap: String(c.cap || ""),
            })),
          };
        }
      } catch {
        tpl = null;
      }
    }
    // Skip the campaign only if the brand's pool has NO connected number at all.
    const probe = await resolveWhatsAppSend(brand);
    if (!probe) {
      summary.push({ id: campaign.id, sent: 0, blocked: "no_connected_instance" });
      continue;
    }

    let sentThisTick = 0;
    let blocked: string | null = null;

    for (let i = 0; i < MAX_PER_TICK_PER_CAMPAIGN; i += 1) {
      const [recipient] = await nextPendingRecipients(campaign.id, 1);
      if (!recipient) break; // campaign drained

      // A customer whose real thread lives on a REPLY-ONLY line (the
      // respond.io-migrated number, or Melsya's own Evolution line) must be
      // answered on that exact line, never on another number from the brand
      // pool — sending from elsewhere opens a second, duplicate conversation
      // row for a customer who already has one (see manual-send/route.ts,
      // which this mirrors, for the 2026-11-12 incident that proved it).
      const inboundLine = await lastInboundLineFor(recipient.phone).catch(() => null);
      const sendPool = inboundLine && isReplyOnlyInstance(inboundLine) ? inboundLine : brand;

      // A reply-only line never starts a conversation on its own: if the
      // customer hasn't written on it within the window, skip them this tick
      // rather than silently falling back to a different (wrong) number.
      if (sendPool && isReplyOnlyInstance(sendPool)) {
        const gate = await checkReplyOnlyAllowed(recipient.phone, sendPool);
        if (!gate.allowed) {
          await markRecipient(recipient.id, "skipped", { error: "reply_only_window_closed" });
          await bumpCampaignCounts(campaign.id, "skipped");
          continue;
        }
      }

      // Pick this recipient's number from the pool (sticky + even distribution),
      // so bulk volume spreads across all of the brand's numbers.
      const target = await resolveWhatsAppSend(sendPool, recipient.phone);
      if (!target) {
        blocked = "no_connected_instance";
        break;
      }

      // Respect that number's rate limit — Evolution only (Meta manages Cloud).
      let sendDelayCfg: RateLimitConfig | undefined;
      if (target.provider === "evolution") {
        const rate = await checkSendAllowed(target.numberKey);
        if (!rate.allowed) {
          blocked = rate.reason;
          break;
        }
        sendDelayCfg = rate.limits;
      }

      // Re-check opt-in at send time — free-form only; templates are allowed cold.
      if (!tpl) {
        const optIn = await getOptInStatus(recipient.phone);
        if (!optIn.allowedForCampaign) {
          await markRecipient(recipient.id, "skipped", { error: "not_opted_in" });
          await bumpCampaignCounts(campaign.id, "skipped");
          continue;
        }
      }

      let evo;
      let savedBody: string;
      if (tpl) {
        savedBody = `📋 قالب: ${tpl.name}`;
        if (tpl.carousel) {
          // Carousel: {{1}} is the per-recipient name, then the campaign's shared
          // body vars (discount/duration/coupon); cards are the same for everyone.
          const name = String(recipient.variables?.name || "").trim() || "عميلنا العزيز";
          const bodyParams = [name, ...tpl.carousel.body];
          const cards = tpl.carousel.cards.map((c) => ({ image: c.id, caption: c.cap }));
          evo = await sendWhatsAppTemplate(
            target,
            recipient.phone,
            tpl.name,
            tpl.lang,
            buildCarouselComponents(bodyParams, cards),
          );
        } else {
          const bodyParams = Object.values(recipient.variables || {}).map((v) => String(v ?? ""));
          evo = await sendWhatsAppTemplate(target, recipient.phone, tpl.name, tpl.lang, buildTemplateComponents(bodyParams));
        }
      } else {
        savedBody = renderTemplate(campaign.template, recipient.variables || {});
        evo = await sendWhatsAppText(target, recipient.phone, savedBody);
      }

      if (evo.ok) {
        await markRecipient(recipient.id, "sent", { wa_message_id: evo.wa_message_id || undefined });
        await bumpCampaignCounts(campaign.id, "sent");
        await saveWhatsAppOutboundEvent({
          customer_phone: recipient.phone,
          body: savedBody,
          status: "sent",
          wa_message_id: evo.wa_message_id,
          conversation_id: null,
          lead_id: null,
          call_id: null,
          agent_id: "campaign",
          brand: brand as ReturnType<typeof normalizeCallCenterBrand>,
          raw_payload: { instance: target.numberKey },
        });
        sentThisTick += 1;
      } else {
        await markRecipient(recipient.id, "failed", { error: evo.error || "send failed" });
        await bumpCampaignCounts(campaign.id, "failed");
        // If the number dropped, stop this campaign for this tick.
        if (evo.status === 503) {
          blocked = "number_unstable";
          break;
        }
      }

      // Human-like gap before the next message (bounded to fit the tick).
      if (i < MAX_PER_TICK_PER_CAMPAIGN - 1) {
        await sleep(Math.min(randomSendDelayMs(sendDelayCfg), 22_000));
      }
    }

    await finishIfDone(campaign.id);
    summary.push({ id: campaign.id, sent: sentThisTick, blocked });
  }

  return summary;
}

export async function POST(request: Request) {
  // Checked here as well as in the middleware: this route sends real WhatsApp
  // messages to real customers, so it must not depend on one line in one file.
  // A signed-in operator triggering a tick from the dashboard is let through by the
  // middleware and arrives here without the header, which is why a session also
  // passes — see src/lib/cron-key.ts.
  if (!isValidCronKey(request) && !readSession(request as NextRequest)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const summary = await process();
    return NextResponse.json({ ok: true, processed: summary.length, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "process failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET(request: Request) {
  return POST(request);
}
