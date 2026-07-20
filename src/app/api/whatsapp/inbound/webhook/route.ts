import { NextResponse } from "next/server";
import {
  extractWebhookInboundPayload,
  isAuthorizedWebhook,
} from "@/lib/whatsapp-gateway-inbound";
import { saveWhatsAppInboundEvent } from "@/lib/whatsapp-inbound-store";
import { resolveCustomerPhoneFromLid } from "@/lib/whatsapp-lid-mapping";
import {
  isWhatsAppLidPhone,
  normalizeWhatsAppPhone,
} from "@/lib/whatsappPhoneUtils";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";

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
    const url = new URL(req.url);
    const brandParam = url.searchParams.get("brand");
    const workspaceBrand = brandParam ? normalizeCallCenterBrand(brandParam) : null;

    if (!isAuthorizedWebhook(req)) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
    }

    const payloadBrand =
      typeof body.brand === "string" ? normalizeCallCenterBrand(body.brand) : workspaceBrand;
    const messages = extractWebhookInboundPayload(body, payloadBrand);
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
      let resolved = { ...message };

      if (isWhatsAppLidPhone(message.customer_phone)) {
        const lidDigits = String(message.customer_phone || "").replace(/\D/g, "");
        const mapped = await resolveCustomerPhoneFromLid(lidDigits);
        if (mapped.data?.customer_phone) {
          resolved = {
            ...message,
            customer_phone: normalizeWhatsAppPhone(mapped.data.customer_phone),
            conversation_id: mapped.data.conversation_id ?? message.conversation_id ?? null,
            raw_payload: {
              from: message.customer_phone,
              lid: lidDigits,
              resolvedPhone: mapped.data.customer_phone,
            },
          };
        } else {
          resolved = {
            ...message,
            raw_payload: {
              from: message.customer_phone,
              lid: lidDigits,
              resolvedPhone: null,
            },
          };
        }
      }

      const saved = await saveWhatsAppInboundEvent(resolved);
      if (saved.message && !saved.messageError) {
        console.log("Inbound message saved for popup", {
          customerPhone: resolved.customer_phone,
          conversationId: resolved.conversation_id,
        });
      }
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
