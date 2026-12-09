import { NextResponse } from "next/server";
import { getBirdiePostCallWhatsAppMessage } from "@/lib/whatsapp-birdie-after-call-message";
import { getPostCallWhatsAppMessage } from "@/lib/whatsapp-after-call-message";
import { registerGatewayInboundWebhook } from "@/lib/whatsapp-gateway-inbound";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { getWhatsAppGatewayBaseUrl, getWhatsAppGatewayToken, getWhatsAppInboundWebhookUrl } from "@/lib/whatsapp-inbound-url";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { isEvolutionConfigured, resolveSendInstance, sendEvolutionText } from "@/lib/whatsapp-evolution";
import { checkSendAllowed } from "@/lib/whatsapp-rate-limit";
import { autoCatchOwner } from "@/lib/customer-owners-db";
import { claimAfterCallOnce } from "@/lib/whatsapp-after-call-once";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizePhone(input: string) {
  return normalizeWhatsAppPhone(input);
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const {
      phone,
      callId,
      leadId,
      agentId,
      agentName,
      customerName,
      message,
      brand,
    } = body || {};

    if (!phone) {
      return NextResponse.json(
        { ok: false, error: "phone is required" },
        { status: 400 },
      );
    }

    const workspaceBrand = brand ? normalizeCallCenterBrand(brand) : null;

    // ── After-call auto-message KILL SWITCH (ops decision 2026-08-09) ──
    // The sales Call Center (birdie/melsya) and Sanad no longer send an automatic
    // WhatsApp message after a call. This is the single central point every after-call
    // send passes through, so gating here disables it for all their pages at once.
    // Re-enable a brand by editing AFTER_CALL_AUTOMSG_DISABLED_BRANDS in .env
    // (comma-separated) or setting it empty. Matches raw + normalized brand so
    // "melsya" is covered whether or not it normalises to "birdie".
    const disabledBrands = (process.env.AFTER_CALL_AUTOMSG_DISABLED_BRANDS ?? "birdie,melsya,sanad")
      .split(",")
      .map((b) => b.trim().toLowerCase())
      .filter(Boolean);
    const rawBrand = String(brand || "").toLowerCase();
    const normBrand = String(workspaceBrand || "").toLowerCase();
    if (disabledBrands.includes(rawBrand) || disabledBrands.includes(normBrand)) {
      return NextResponse.json({
        ok: true,
        skipped: true,
        reason: "after_call_automsg_disabled",
        brand: workspaceBrand ?? rawBrand ?? null,
      });
    }

    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      return NextResponse.json({ ok: false, error: "Invalid phone number" }, { status: 400 });
    }

    const sentMessage =
      workspaceBrand === "birdie"
        ? getBirdiePostCallWhatsAppMessage(message)
        : getPostCallWhatsAppMessage(message);

    // ── Prefer Evolution (the new system) ──
    const evoInstance = await resolveSendInstance(workspaceBrand, normalizedPhone);
    if (evoInstance) {
      const rate = await checkSendAllowed(evoInstance);
      if (!rate.allowed && rate.reason === "daily_cap") {
        return NextResponse.json({ ok: false, error: "daily cap reached", reason: "daily_cap" }, { status: 429 });
      }

      // Sanad: send the auto after-call message only ONCE per number (first call).
      // Repeat calls to the same number are skipped to avoid messaging non-WhatsApp
      // numbers over and over (anti-ban / anti-flood).
      if (workspaceBrand === "sanad") {
        const claim = await claimAfterCallOnce(normalizedPhone, "sanad");
        if (claim.status === "already_sent") {
          return NextResponse.json({
            ok: true,
            skipped: true,
            reason: "already_sent_once",
            brand: workspaceBrand,
          });
        }
      }

      const evo = await sendEvolutionText(evoInstance, normalizedPhone, sentMessage);
      if (!evo.ok) {
        return NextResponse.json({ ok: false, error: evo.error || "send failed", via: "evolution" }, { status: evo.status || 502 });
      }
      const savedEvo = await saveWhatsAppOutboundEvent({
        customer_phone: normalizedPhone,
        body: sentMessage,
        status: "sent",
        wa_message_id: evo.wa_message_id,
        conversation_id: callId || null,
        call_id: callId || null,
        lead_id: leadId || null,
        agent_id: agentId || null,
        brand: evoInstance as ReturnType<typeof normalizeCallCenterBrand>,
      });
      await autoCatchOwner(normalizedPhone, agentId, agentName, evoInstance);
      return NextResponse.json({
        ok: true,
        via: "evolution",
        wa_message_id: evo.wa_message_id,
        savedToSupabase: Boolean(savedEvo.message || savedEvo.conversation),
        status: savedEvo.message?.status ?? "sent",
        brand: workspaceBrand,
      });
    }

    // Evolution configured but no number connected -> clear error, skip dead gateway.
    if (isEvolutionConfigured()) {
      return NextResponse.json(
        { ok: false, error: "WhatsApp number is disconnected — reconnect it.", reason: "no_connected_instance" },
        { status: 503 },
      );
    }

    // ── Fallback: legacy gateway ──
    const gatewayBaseUrl = getWhatsAppGatewayBaseUrl(workspaceBrand);
    const gatewayToken = getWhatsAppGatewayToken(workspaceBrand);

    if (!gatewayBaseUrl || !gatewayToken) {
      return NextResponse.json(
        { ok: false, error: "WhatsApp gateway environment variables are missing" },
        { status: 500 },
      );
    }

    const inboundWebhookUrl = getWhatsAppInboundWebhookUrl(workspaceBrand);

    const payload = {
      to: normalizedPhone,
      message: sentMessage,
      callId: callId || `manual-${Date.now()}`,
      leadId: leadId || null,
      agentId: agentId || null,
      agentName: agentName || null,
      webhookUrl: inboundWebhookUrl,
      inboundWebhookUrl,
      callbackUrl: inboundWebhookUrl,
      brand: workspaceBrand || undefined,
    };

    void registerGatewayInboundWebhook(workspaceBrand);

    const gatewayEndpoint = `${gatewayBaseUrl}/send-whatsapp`;

    const gatewayResponse = await fetch(gatewayEndpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${gatewayToken}`,
      },
      body: JSON.stringify(payload),
    });

    const gatewayText = await gatewayResponse.text();

    let gatewayResult: { ok?: boolean; error?: string; [key: string]: unknown } | null = null;

    try {
      gatewayResult = gatewayText ? JSON.parse(gatewayText) : null;
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: "WhatsApp gateway returned non-JSON response",
          gatewayStatus: gatewayResponse.status,
          gatewayUrl: gatewayEndpoint,
          gatewayBodyPreview: gatewayText.slice(0, 500),
        },
        { status: 502 },
      );
    }

    if (!gatewayResponse.ok || !gatewayResult?.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: gatewayResult?.error || "WhatsApp gateway send failed",
          gatewayStatus: gatewayResponse.status,
          gatewayResult,
        },
        { status: gatewayResponse.status || 502 },
      );
    }

    const waMessageId =
      (typeof gatewayResult?.wa_message_id === "string" && gatewayResult.wa_message_id) ||
      (typeof gatewayResult?.messageId === "string" && gatewayResult.messageId) ||
      (typeof gatewayResult?.id === "string" && gatewayResult.id) ||
      null;

    const saved = await saveWhatsAppOutboundEvent({
      customer_phone: normalizedPhone,
      body: sentMessage,
      status: "sent",
      wa_message_id: waMessageId,
      conversation_id: callId || null,
      call_id: callId || null,
      lead_id: leadId || null,
      agent_id: agentId || null,
      brand: workspaceBrand,
    });

    if (saved.messageError || saved.conversationError) {
      console.warn("[WhatsApp] outbound save after call failed:", {
        messageError: saved.messageError?.message,
        conversationError: saved.conversationError?.message,
      });
    }

    return NextResponse.json({
      ...gatewayResult,
      savedToSupabase: Boolean(saved.message || saved.conversation),
      inboundWebhookUrl,
      deliveryStatus: saved.message?.status ?? "sent",
      status: saved.message?.status ?? "sent",
      brand: workspaceBrand,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to send WhatsApp message";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
