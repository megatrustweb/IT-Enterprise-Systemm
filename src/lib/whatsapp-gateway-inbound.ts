import {
  insertWhatsAppMessage,
  normalizeInboundDirection,
} from "@/lib/whatsapp-messages-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

type GatewayInboundPayload = {
  id?: string;
  from?: string;
  to?: string;
  phone?: string;
  customer_phone?: string;
  customerPhone?: string;
  body?: string;
  message?: string;
  text?: string;
  wa_message_id?: string;
  messageId?: string;
  idMessage?: string;
  direction?: string;
  created_at?: string;
  timestamp?: string | number;
};

function getGatewayAuth() {
  const gatewayBaseUrl = process.env.WHATSAPP_GATEWAY_URL?.replace(/\/+$/, "");
  const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN;
  return { gatewayBaseUrl, gatewayToken };
}

function parseGatewayInboundRows(payload: unknown): GatewayInboundPayload[] {
  if (!payload || typeof payload !== "object") return [];

  const root = payload as Record<string, unknown>;
  const candidates = [root.messages, root.data, root.items, root.results];

  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate as GatewayInboundPayload[];
    }
  }

  if (Array.isArray(payload)) {
    return payload as GatewayInboundPayload[];
  }

  if (root.message || root.body || root.text) {
    return [root as GatewayInboundPayload];
  }

  return [];
}

export function mapGatewayInboundPayload(payload: GatewayInboundPayload) {
  const rawPhone =
    payload.customer_phone ||
    payload.customerPhone ||
    payload.from ||
    payload.phone ||
    "";

  const body = String(payload.body || payload.message || payload.text || "").trim();
  const waMessageId =
    payload.wa_message_id || payload.messageId || payload.idMessage || payload.id || null;

  let createdAt: string | undefined;
  if (payload.created_at) {
    createdAt = payload.created_at;
  } else if (payload.timestamp) {
    const numeric = Number(payload.timestamp);
    createdAt = Number.isFinite(numeric)
      ? new Date(numeric > 1_000_000_000_000 ? numeric : numeric * 1000).toISOString()
      : undefined;
  }

  const normalizedPhone = normalizeWhatsAppPhone(rawPhone) || String(rawPhone || "").trim();
  if (!normalizedPhone && !waMessageId) {
    return null;
  }

  return {
    customer_phone: normalizedPhone || String(rawPhone || waMessageId || "").trim(),
    body: body || "(no text)",
    direction: "inbound" as const,
    status: "received",
    wa_message_id: waMessageId,
    created_at: createdAt,
  };
}

export async function syncInboundFromGateway(since?: string) {
  const { gatewayBaseUrl, gatewayToken } = getGatewayAuth();
  if (!gatewayBaseUrl || !gatewayToken) {
    return { synced: 0, skipped: "gateway_not_configured" as const };
  }

  const query = since ? `?since=${encodeURIComponent(since)}` : "";
  const paths = [
    `/inbound-messages${query}`,
    `/whatsapp/inbound/latest${query}`,
    `/whatsapp/inbound${query}`,
    `/messages/inbound${query}`,
  ];

  let rows: GatewayInboundPayload[] = [];

  for (const path of paths) {
    try {
      const response = await fetch(`${gatewayBaseUrl}${path}`, {
        headers: {
          Authorization: `Bearer ${gatewayToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      });

      if (!response.ok) continue;

      const payload = await response.json().catch(() => null);
      const parsed = parseGatewayInboundRows(payload);
      if (parsed.length) {
        rows = parsed;
        break;
      }
    } catch {
      // try next endpoint
    }
  }

  if (!rows.length) {
    return { synced: 0, skipped: "no_gateway_rows" as const };
  }

  let synced = 0;

  for (const row of rows) {
    if (row.direction && !normalizeInboundDirection(row.direction)) {
      continue;
    }

    const mapped = mapGatewayInboundPayload(row);
    if (!mapped) continue;

    const { error } = await insertWhatsAppMessage(mapped);
    if (!error) {
      synced += 1;
    }
  }

  return { synced, skipped: null };
}

export function extractWebhookInboundPayload(body: Record<string, unknown>) {
  if (Array.isArray(body.messages)) {
    return (body.messages as GatewayInboundPayload[]).map(mapGatewayInboundPayload).filter(Boolean);
  }

  const mapped = mapGatewayInboundPayload(body as GatewayInboundPayload);
  return mapped ? [mapped] : [];
}

export function isAuthorizedWebhook(req: Request) {
  const gatewayToken = process.env.WHATSAPP_GATEWAY_TOKEN;
  const webhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET;
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const headerSecret = req.headers.get("x-webhook-secret") || "";

  if (webhookSecret && headerSecret === webhookSecret) return true;
  if (gatewayToken && bearer === gatewayToken) return true;
  return false;
}
