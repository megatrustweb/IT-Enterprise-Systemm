import { NextResponse } from "next/server";
import { syncInboundFromGateway } from "@/lib/whatsapp-gateway-inbound";
import {
  listRecentInboundMessages,
  listRecentOutboundForLidMap,
} from "@/lib/whatsapp-messages-db";
import {
  buildLidToPhoneMap,
  looksLikeRealWhatsAppPhone,
  normalizeWhatsAppPhone,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function resolveInboundPhone(
  message: WhatsAppMessageRow,
  lidToPhone: Record<string, string>,
) {
  const raw = String(message.customer_phone || "").replace(/\D/g, "");
  if (!raw) return message.customer_phone;

  const normalized = normalizeWhatsAppPhone(raw);
  if (looksLikeRealWhatsAppPhone(normalized)) {
    return normalized;
  }

  if (lidToPhone[raw]) {
    return lidToPhone[raw];
  }

  return message.customer_phone;
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const since = url.searchParams.get("since") || undefined;
    const skipSync = url.searchParams.get("skip_sync") === "true";

    if (!skipSync) {
      await syncInboundFromGateway(since);
    }

    const { data, error } = await listRecentInboundMessages({ since, limit: 50 });

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const inboundRows = (data || []) as WhatsAppMessageRow[];
    const { data: recentOutbound } = await listRecentOutboundForLidMap(500);

    const lidToPhone = buildLidToPhoneMap([
      ...inboundRows,
      ...((recentOutbound || []) as WhatsAppMessageRow[]),
    ]);

    const messages = inboundRows.map((row) => ({
      ...row,
      customer_phone: resolveInboundPhone(row, lidToPhone),
      body: String(row.body || "").trim() || "(no text)",
    }));

    return NextResponse.json({
      ok: true,
      messages,
      serverTime: new Date().toISOString(),
      inboundCount: messages.length,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch inbound WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
