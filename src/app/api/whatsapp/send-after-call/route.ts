import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizePhone(input: string) {
  const digits = String(input || "").replace(/\D/g, "");

  if (!digits) return "";

  // Egypt local: 01xxxxxxxxx -> 201xxxxxxxxx
  if (digits.startsWith("01") && digits.length === 11) {
    return `2${digits}`;
  }

  // Saudi local: 05xxxxxxxx -> 9665xxxxxxxx
  if (digits.startsWith("05") && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }

  return digits;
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

    const gatewayUrl = process.env.WHATSAPP_GATEWAY_URL;
    const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN;

    if (!gatewayUrl || !gatewayToken) {
      return NextResponse.json(
        { ok: false, error: "WhatsApp gateway environment variables are missing" },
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

    const response = await fetch(`${gatewayUrl.replace(/\/$/, "")}/send-whatsapp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gatewayToken}`,
      },
      body: JSON.stringify({
        to: normalizedPhone,
        message: message || defaultMessage,
        callId: callId || `manual-${Date.now()}`,
        leadId: leadId || null,
        agentId: agentId || null,
        agentName: agentName || null,
      }),
    });

    const result = await response.json().catch(() => ({
      ok: false,
      error: "Invalid response from WhatsApp gateway",
    }));

    return NextResponse.json(result, { status: response.status });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to send WhatsApp message";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
