import { NextResponse } from "next/server";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { resolveSendInstance, sendEvolutionText } from "@/lib/whatsapp-evolution";
import { checkSendAllowed, randomSendDelayMs, sleep } from "@/lib/whatsapp-rate-limit";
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
    // Skip the campaign only if the brand's pool has NO connected number at all.
    const probe = await resolveSendInstance(brand);
    if (!probe) {
      summary.push({ id: campaign.id, sent: 0, blocked: "no_connected_instance" });
      continue;
    }

    let sentThisTick = 0;
    let blocked: string | null = null;

    for (let i = 0; i < MAX_PER_TICK_PER_CAMPAIGN; i += 1) {
      const [recipient] = await nextPendingRecipients(campaign.id, 1);
      if (!recipient) break; // campaign drained

      // Pick this recipient's number from the pool (sticky + even distribution),
      // so bulk volume spreads across all of the brand's numbers.
      const instance = await resolveSendInstance(brand, recipient.phone);
      if (!instance) {
        blocked = "no_connected_instance";
        break;
      }

      // Respect that number's rate limit.
      const rate = await checkSendAllowed(instance);
      if (!rate.allowed) {
        blocked = rate.reason;
        break;
      }

      // Re-check opt-in at send time (safety).
      const optIn = await getOptInStatus(recipient.phone);
      if (!optIn.allowedForCampaign) {
        await markRecipient(recipient.id, "skipped", { error: "not_opted_in" });
        await bumpCampaignCounts(campaign.id, "skipped");
        continue;
      }

      const message = renderTemplate(campaign.template, recipient.variables || {});
      const evo = await sendEvolutionText(instance, recipient.phone, message);

      if (evo.ok) {
        await markRecipient(recipient.id, "sent", { wa_message_id: evo.wa_message_id || undefined });
        await bumpCampaignCounts(campaign.id, "sent");
        await saveWhatsAppOutboundEvent({
          customer_phone: recipient.phone,
          body: message,
          status: "sent",
          wa_message_id: evo.wa_message_id,
          conversation_id: null,
          lead_id: null,
          call_id: null,
          agent_id: "campaign",
          brand: brand as ReturnType<typeof normalizeCallCenterBrand>,
          raw_payload: { instance },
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
        await sleep(Math.min(randomSendDelayMs(rate.limits), 22_000));
      }
    }

    await finishIfDone(campaign.id);
    summary.push({ id: campaign.id, sent: sentThisTick, blocked });
  }

  return summary;
}

export async function POST() {
  try {
    const summary = await process();
    return NextResponse.json({ ok: true, processed: summary.length, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "process failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET() {
  return POST();
}
