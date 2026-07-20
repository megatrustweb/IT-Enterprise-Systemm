import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EVOLUTION_API_BASE =
  process.env.EVOLUTION_API_BASE?.replace(/\/$/, "") || "http://5.9.246.221:8080";
const EVOLUTION_API_KEY =
  process.env.EVOLUTION_API_KEY || "MegaTrustGlobalToken2026";
const EVOLUTION_INSTANCE = process.env.EVOLUTION_INSTANCE || "MegaCRM";

function normalizePhoneNumber(phone: string) {
  return phone.replace(/[^\d+]/g, "");
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const body = (await request.json()) as {
      phone?: string;
      message?: string;
      name?: string;
    };

    const phone = normalizePhoneNumber(body.phone || "");
    const message =
      body.message?.trim() ||
      `Hello ${body.name || "there"}, this is MegaTrust CRM support.`;

    if (!phone) {
      return NextResponse.json(
        { ok: false, message: "Missing WhatsApp phone number." },
        { status: 400 },
      );
    }

    const response = await fetch(
      `${EVOLUTION_API_BASE}/message/sendText/${EVOLUTION_INSTANCE}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apiKey: EVOLUTION_API_KEY,
        },
        body: JSON.stringify({
          number: phone,
          text: message,
        }),
        cache: "no-store",
      },
    );

    const text = await response.text();
    const data = text ? JSON.parse(text) : null;

    if (!response.ok) {
      throw new Error(`Evolution API failed: ${response.status} ${text}`);
    }

    return NextResponse.json({
      ok: true,
      phone,
      data,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown WhatsApp error";
    console.error("[API /api/crm/whatsapp-notify]", message);

    return NextResponse.json(
      {
        ok: false,
        message,
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}
