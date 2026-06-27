import { NextResponse } from "next/server";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { insertWhatsAppMessage } from "@/lib/whatsapp-messages-db";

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
    } = body || {};

    if (!phone) {
      return NextResponse.json(
        { ok: false, error: "phone is required" },
        { status: 400 },
      );
    }

    const gatewayBaseUrl = process.env.WHATSAPP_GATEWAY_URL?.replace(/\/+$/, "");
    const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN;

    if (!gatewayBaseUrl || !gatewayToken) {
      return NextResponse.json(
        {
          ok: false,
          error: "WhatsApp gateway environment variables are missing",
          hasGatewayUrl: Boolean(gatewayBaseUrl),
          hasGatewayToken: Boolean(gatewayToken),
        },
        { status: 500 },
      );
    }

    const normalizedPhone = normalizePhone(phone);

    if (!normalizedPhone) {
      return NextResponse.json(
        { ok: false, error: "Invalid phone number" },
        { status: 400 },
      );
    }

    const defaultMessage = customerName
      ? `أستاذ/ة ${customerName}، شكراً لتواصلك معنا. تم إنهاء المكالمة، ولو عندك أي استفسار ابعتلنا هنا.`
      : `شكراً لتواصلك معنا. تم إنهاء المكالمة، ولو عندك أي استفسار ابعتلنا هنا.`;

    const payload = {
      to: normalizedPhone,
      message: message || defaultMessage,
      callId: callId || `manual-${Date.now()}`,
      leadId: leadId || null,
      agentId: agentId || null,
      agentName: agentName || null,
    };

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

    const sentMessage = message || defaultMessage;
    const waMessageId =
      (typeof gatewayResult?.wa_message_id === "string" && gatewayResult.wa_message_id) ||
      (typeof gatewayResult?.messageId === "string" && gatewayResult.messageId) ||
      (typeof gatewayResult?.id === "string" && gatewayResult.id) ||
      null;

    const { error: saveError } = await insertWhatsAppMessage({
      customer_phone: normalizedPhone,
      body: sentMessage,
      direction: "outbound",
      status: "sent",
      wa_message_id: waMessageId,
      conversation_id: callId || null,
    });

    if (saveError) {
      console.warn("[WhatsApp] outbound save after call failed:", saveError.message);
    }

    return NextResponse.json({
      ...gatewayResult,
      savedToSupabase: !saveError,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to send WhatsApp message";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
