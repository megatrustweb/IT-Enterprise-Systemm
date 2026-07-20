import { NextResponse } from "next/server";
import {
  isAuthorizedWebhook,
  registerGatewayInboundWebhook,
} from "@/lib/whatsapp-gateway-inbound";
import { saveWhatsAppInboundEvent } from "@/lib/whatsapp-inbound-store";
import { getWhatsAppInboundWebhookUrl } from "@/lib/whatsapp-inbound-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const webhookUrl = getWhatsAppInboundWebhookUrl();
  const registration = webhookUrl ? await registerGatewayInboundWebhook() : null;

  return NextResponse.json({
    ok: true,
    webhookUrl,
    gatewayRegistration: registration,
    instructions: {
      ar: "يجب على فريق WhatsApp Gateway ضبط INBOUND_WEBHOOK_URL على الرابط أعلاه، أو إعادة تفعيل حفظ Supabase على السيرفر.",
      en: "WhatsApp Gateway team must set INBOUND_WEBHOOK_URL to the URL above, or re-enable Supabase writes on the gateway server.",
    },
    testPayload: {
      from: "201210127126",
      body: "test inbound message",
      wa_message_id: `test-${Date.now()}`,
    },
  });
}

export async function POST(req: Request) {
  if (!isAuthorizedWebhook(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const phone = String(body.phone || body.from || "201210127126");
  const message = String(body.body || body.message || "WhatsApp popup test message");

  const saved = await saveWhatsAppInboundEvent({
    customer_phone: phone,
    body: message,
    wa_message_id: `test-${Date.now()}`,
  });

  if (!saved.message && !saved.conversation) {
    return NextResponse.json(
      {
        ok: false,
        error:
          saved.messageError?.message ||
          saved.conversationError?.message ||
          "Failed to save test inbound message",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    saved,
    hint: "Open the dashboard — popup should appear within 3 seconds.",
  });
}
