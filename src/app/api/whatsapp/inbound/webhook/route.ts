import { NextResponse } from "next/server";
import { insertWhatsAppMessage } from "@/lib/whatsapp-messages-db";
import {
  extractWebhookInboundPayload,
  isAuthorizedWebhook,
} from "@/lib/whatsapp-gateway-inbound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: "whatsapp-inbound-webhook",
    hint: "POST inbound WhatsApp payloads here with Authorization: Bearer WHATSAPP_GATEWAY_TOKEN",
  });
}

export async function POST(req: Request) {
  try {
    if (!isAuthorizedWebhook(req)) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const messages = extractWebhookInboundPayload(body);
    if (!messages.length) {
      return NextResponse.json(
        { ok: false, error: "No inbound message fields found in payload" },
        { status: 400 },
      );
    }

    const savedIds: string[] = [];

    for (const message of messages) {
      const { data, error } = await insertWhatsAppMessage(message);
      if (error) {
        console.warn("[WhatsApp webhook] insert failed:", error.message);
        continue;
      }
      if (data?.id) {
        savedIds.push(data.id);
      }
    }

    if (!savedIds.length) {
      return NextResponse.json(
        { ok: false, error: "Failed to save inbound WhatsApp message" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      saved: savedIds.length,
      ids: savedIds,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Webhook handler failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
