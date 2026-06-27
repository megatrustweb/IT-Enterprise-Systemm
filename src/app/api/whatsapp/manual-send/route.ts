import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { registerGatewayInboundWebhook } from "@/lib/whatsapp-gateway-inbound";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { getWhatsAppInboundWebhookUrl } from "@/lib/whatsapp-inbound-url";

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

function looksLikeRealPhone(digits: string) {
  if (!digits) return false;

  // Egypt international
  if (digits.startsWith("20") && digits.length >= 12 && digits.length <= 13) {
    return true;
  }

  // Egypt local
  if (digits.startsWith("01") && digits.length === 11) {
    return true;
  }

  // Saudi international
  if (digits.startsWith("9665") && digits.length === 12) {
    return true;
  }

  // Saudi local
  if (digits.startsWith("05") && digits.length === 10) {
    return true;
  }

  return false;
}

async function resolvePhoneFromLid(inputPhone: string) {
  const digits = String(inputPhone || "").replace(/\D/g, "");

  if (!digits) return "";

  const normalized = normalizePhone(digits);

  if (looksLikeRealPhone(normalized)) {
    return normalized;
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return normalized;
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data, error } = await supabase
    .from("whatsapp_messages")
    .select("customer_phone, wa_message_id, created_at")
    .eq("direction", "outbound")
    .ilike("wa_message_id", `%${digits}@lid%`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("[WhatsApp] failed to resolve LID:", error.message);
    return normalized;
  }

  if (data?.customer_phone) {
    return normalizePhone(data.customer_phone);
  }

  return normalized;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();

    const { phone, message, leadId, agentId, agentName, customerName } = body || {};

    if (!phone) {
      return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });
    }

    if (!message || !String(message).trim()) {
      return NextResponse.json({ ok: false, error: "message is required" }, { status: 400 });
    }

    const gatewayUrl = process.env.WHATSAPP_GATEWAY_URL;
    const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN;

    if (!gatewayUrl || !gatewayToken) {
      return NextResponse.json(
        {
          ok: false,
          error: "WhatsApp gateway environment variables are missing",
          hasGatewayUrl: Boolean(gatewayUrl),
          hasGatewayToken: Boolean(gatewayToken),
        },
        { status: 500 },
      );
    }

    const resolvedPhone = await resolvePhoneFromLid(phone);

    if (!resolvedPhone) {
      return NextResponse.json({ ok: false, error: "Invalid phone number" }, { status: 400 });
    }

    console.log("[WhatsApp] manual send recipient resolved:", {
      inputPhone: phone,
      resolvedPhone,
    });

    const inboundWebhookUrl = getWhatsAppInboundWebhookUrl();
    void registerGatewayInboundWebhook();

    const response = await fetch(`${gatewayUrl}/send-whatsapp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gatewayToken}`,
      },
      body: JSON.stringify({
        to: resolvedPhone,
        message: String(message).trim(),
        callId: `manual-${Date.now()}`,
        leadId: leadId || null,
        agentId: agentId || null,
        agentName: agentName || null,
        customerName: customerName || null,
        webhookUrl: inboundWebhookUrl,
        inboundWebhookUrl,
        callbackUrl: inboundWebhookUrl,
      }),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result?.error || "WhatsApp gateway send failed",
          gatewayStatus: response.status,
          gatewayResult: result,
          resolvedPhone,
        },
        { status: response.status || 500 },
      );
    }

    const waMessageId =
      (typeof result?.wa_message_id === "string" && result.wa_message_id) ||
      (typeof result?.messageId === "string" && result.messageId) ||
      (typeof result?.id === "string" && result.id) ||
      null;

    const saved = await saveWhatsAppOutboundEvent({
      customer_phone: resolvedPhone,
      body: String(message).trim(),
      status: "sent",
      wa_message_id: waMessageId,
      conversation_id: leadId || null,
    });

    if (saved.messageError || saved.conversationError) {
      console.warn("[WhatsApp] manual outbound save failed:", {
        messageError: saved.messageError?.message,
        conversationError: saved.conversationError?.message,
      });
    }

    return NextResponse.json({
      ...result,
      resolvedPhone,
      savedToSupabase: Boolean(saved.message || saved.conversation),
      inboundWebhookUrl,
    });
  } catch (error: unknown) {
    console.error("[WhatsApp] manual-send API error:", error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Failed to send WhatsApp message",
      },
      { status: 500 },
    );
  }
}
