import { NextResponse } from "next/server";
import {
  extractWebhookInboundPayload,
  isAuthorizedWebhook,
} from "@/lib/whatsapp-gateway-inbound";
import { saveWhatsAppInboundEvent } from "@/lib/whatsapp-inbound-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    endpoint: "whatsapp-inbound-webhook",
    hint: "Gateway must POST customer replies here when messages arrive.",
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
        {
          ok: false,
          error: "No inbound message fields found in payload",
          acceptedFields: ["from", "customer_phone", "body", "message", "text", "wa_message_id"],
        },
        { status: 400 },
      );
    }

    const savedIds: string[] = [];
    const errors: string[] = [];

    for (const message of messages) {
      const saved = await saveWhatsAppInboundEvent(message);
      const messageId = saved.message && "id" in saved.message ? String(saved.message.id) : null;

      if (messageId) {
        savedIds.push(messageId);
        continue;
      }

      const errorMessage =
        saved.messageError?.message ||
        saved.conversationError?.message ||
        "Failed to save inbound WhatsApp message";
      errors.push(errorMessage);
      console.warn("[WhatsApp webhook] save failed:", errorMessage);
    }

    if (!savedIds.length) {
      return NextResponse.json(
        { ok: false, error: errors[0] || "Failed to save inbound WhatsApp message", errors },
        { status: 500 },
      );
    }

    return NextResponse.json({
      ok: true,
      saved: savedIds.length,
      ids: savedIds,
      errors: errors.length ? errors : undefined,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Webhook handler failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
