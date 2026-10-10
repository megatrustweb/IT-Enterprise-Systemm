import type { WhatsAppMessageInsert } from "@/lib/whatsapp-messages-db";
import { normalizeCallCenterBrand, type CallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import {
  getWhatsAppGatewayBaseUrl,
  getWhatsAppGatewayToken,
  getWhatsAppInboundWebhookUrl,
} from "@/lib/whatsapp-inbound-url";
import { safeEqual } from "@/lib/safe-compare";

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
  brand?: string;
  data?: {
    key?: { remoteJid?: string; id?: string };
    message?: {
      conversation?: string;
      extendedTextMessage?: { text?: string };
    };
    messageTimestamp?: number | string;
  };
  key?: { remoteJid?: string; id?: string };
  remoteJid?: string;
};

function extractPhoneFromJid(jid: string | undefined) {
  if (!jid) return "";
  return jid.replace(/@.+$/, "").replace(/\D/g, "");
}

function extractBodyFromPayload(payload: GatewayInboundPayload) {
  const direct = payload.body || payload.message || payload.text;
  if (direct) return String(direct).trim();

  const nested =
    payload.data?.message?.conversation ||
    payload.data?.message?.extendedTextMessage?.text;

  return nested ? String(nested).trim() : "";
}

function extractPhoneFromPayload(payload: GatewayInboundPayload) {
  const fromField = String(payload.from || "");
  if (fromField.endsWith("@lid")) {
    return fromField.replace(/@lid$/i, "").replace(/\D/g, "");
  }

  const raw =
    payload.customer_phone ||
    payload.customerPhone ||
    payload.from ||
    payload.phone ||
    extractPhoneFromJid(payload.data?.key?.remoteJid) ||
    extractPhoneFromJid(payload.key?.remoteJid) ||
    extractPhoneFromJid(payload.remoteJid) ||
    "";

  return normalizeWhatsAppPhone(raw) || String(raw || "").trim();
}

function extractWaMessageId(payload: GatewayInboundPayload) {
  return (
    payload.wa_message_id ||
    payload.messageId ||
    payload.idMessage ||
    payload.id ||
    payload.data?.key?.id ||
    payload.key?.id ||
    null
  );
}

function extractCreatedAt(payload: GatewayInboundPayload) {
  if (payload.created_at) return payload.created_at;

  const timestamp = payload.timestamp ?? payload.data?.messageTimestamp;
  if (timestamp === undefined || timestamp === null) return undefined;

  const numeric = Number(timestamp);
  if (!Number.isFinite(numeric)) return undefined;

  return new Date(numeric > 1_000_000_000_000 ? numeric : numeric * 1000).toISOString();
}

export function normalizeInboundDirection(value: string | null | undefined) {
  const direction = String(value || "").trim().toLowerCase();
  return (
    !direction ||
    direction === "inbound" ||
    direction === "incoming" ||
    direction === "in" ||
    direction === "received"
  );
}

export function mapGatewayInboundPayload(
  payload: GatewayInboundPayload,
  brand?: CallCenterBrand | null,
): WhatsAppMessageInsert | null {
  const customerPhone = extractPhoneFromPayload(payload);
  const body = extractBodyFromPayload(payload);
  const waMessageId = extractWaMessageId(payload);
  const createdAt = extractCreatedAt(payload);
  const resolvedBrand = brand || (payload.brand ? normalizeCallCenterBrand(payload.brand) : null);

  if (!customerPhone && !waMessageId) return null;
  if (!body && !waMessageId) return null;

  return {
    customer_phone: customerPhone || String(waMessageId || "").trim(),
    body: body || "(no text)",
    direction: "inbound",
    status: "received",
    wa_message_id: waMessageId,
    created_at: createdAt,
    brand: resolvedBrand,
    raw_payload: {
      ...(payload.brand ? { sourceBrand: payload.brand } : {}),
      ...(resolvedBrand ? { brand: resolvedBrand } : {}),
    },
  };
}

function collectPayloadObjects(body: Record<string, unknown>): GatewayInboundPayload[] {
  const rows: GatewayInboundPayload[] = [];

  const arrays = [body.messages, body.items, body.results, body.data];
  for (const candidate of arrays) {
    if (Array.isArray(candidate)) {
      rows.push(...(candidate as GatewayInboundPayload[]));
    }
  }

  if (Array.isArray(body)) {
    rows.push(...(body as GatewayInboundPayload[]));
  }

  if (!rows.length && (body.message || body.body || body.text || body.from || body.customer_phone)) {
    rows.push(body as GatewayInboundPayload);
  }

  if (!rows.length && body.data && typeof body.data === "object") {
    rows.push({ data: body.data as GatewayInboundPayload["data"] });
  }

  return rows;
}

export function extractWebhookInboundPayload(body: Record<string, unknown>, brand?: CallCenterBrand | null) {
  return collectPayloadObjects(body)
    .map((row) => mapGatewayInboundPayload(row, brand))
    .filter((row): row is WhatsAppMessageInsert => Boolean(row));
}

export function isAuthorizedWebhook(req: Request) {
  const tokens = [
    process.env.WHATSAPP_GATEWAY_TOKEN,
    process.env.WHATSAPP_SANAD_GATEWAY_TOKEN,
    process.env.WHATSAPP_BIRDIE_GATEWAY_TOKEN,
    process.env.WHATSAPP_GATEWAY_TOKEN_SANAD,
    process.env.WHATSAPP_GATEWAY_TOKEN_BIRDIE,
  ].filter(Boolean);
  const webhookSecret = process.env.WHATSAPP_WEBHOOK_SECRET;
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const headerSecret = req.headers.get("x-webhook-secret") || "";

  // Constant-time throughout: these are shared secrets, and `includes` on an array
  // of tokens compares them byte-by-byte with early exit.
  if (safeEqual(headerSecret, webhookSecret)) return true;
  if (bearer && tokens.some((token) => safeEqual(bearer, token))) return true;

  // Unsigned webhooks are for local debugging only. The env flag used to work
  // anywhere, so one stray line in the production .env would have accepted forged
  // customer messages from the whole internet; now production ignores it.
  if (process.env.NODE_ENV !== "production" && process.env.WHATSAPP_ALLOW_UNSIGNED_WEBHOOK === "true") {
    return true;
  }

  return false;
}

export async function registerGatewayInboundWebhook(brand?: CallCenterBrand | null) {
  const gatewayBaseUrl = getWhatsAppGatewayBaseUrl(brand);
  const gatewayToken = getWhatsAppGatewayToken(brand);
  const webhookUrl = getWhatsAppInboundWebhookUrl(brand);

  if (!gatewayBaseUrl || !gatewayToken || !webhookUrl) {
    return { ok: false, reason: "missing_config" as const };
  }

  const payload = {
    url: webhookUrl,
    webhookUrl,
    inboundWebhookUrl: webhookUrl,
    callbackUrl: webhookUrl,
  };

  const paths = ["/set-webhook", "/webhook", "/api/webhook", "/config/webhook"];

  for (const path of paths) {
    try {
      const response = await fetch(`${gatewayBaseUrl}${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${gatewayToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(payload),
        cache: "no-store",
      });

      if (response.ok) {
        const result = await response.json().catch(() => null);
        return { ok: true, path, result };
      }
    } catch {
      // try next endpoint
    }
  }

  return { ok: false, reason: "gateway_has_no_webhook_api" as const, webhookUrl };
}

export async function syncInboundFromGateway(_since?: string) {
  // voip.appsanad.com has no public inbound pull API — inbound must arrive via webhook
  // or direct Supabase writes from the gateway service.
  return { synced: 0, skipped: "webhook_only" as const };
}
