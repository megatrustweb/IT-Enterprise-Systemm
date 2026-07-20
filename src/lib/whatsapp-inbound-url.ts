import { normalizeCallCenterBrand, type CallCenterBrand } from "@/lib/call-center-workspaces";

function appendBrand(url: string, brand?: CallCenterBrand | null) {
  if (!brand) return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}brand=${encodeURIComponent(brand)}`;
}

export function getWhatsAppInboundWebhookUrl(brand?: CallCenterBrand | null) {
  const explicit = process.env.WHATSAPP_INBOUND_WEBHOOK_URL?.trim();
  if (explicit) {
    return appendBrand(explicit.replace(/\/+$/, ""), brand);
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (appUrl) {
    return appendBrand(`${appUrl}/api/whatsapp/inbound/webhook`, brand);
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return appendBrand(`https://${vercelUrl}/api/whatsapp/inbound/webhook`, brand);
  }

  return null;
}

function getBrandEnvValue(brand: CallCenterBrand | null, suffix: "GATEWAY_URL" | "GATEWAY_TOKEN") {
  if (!brand) return null;
  const upper = brand.toUpperCase();
  return (
    process.env[`WHATSAPP_${upper}_${suffix}`] ||
    process.env[`WHATSAPP_${suffix}_${upper}`] ||
    null
  );
}

export function getWhatsAppGatewayBaseUrl(brandInput?: unknown) {
  const brand = brandInput ? normalizeCallCenterBrand(brandInput) : null;
  return (
    getBrandEnvValue(brand, "GATEWAY_URL") ||
    process.env.WHATSAPP_GATEWAY_URL ||
    null
  )?.replace(/\/+$/, "") || null;
}

export function getWhatsAppGatewayToken(brandInput?: unknown) {
  const brand = brandInput ? normalizeCallCenterBrand(brandInput) : null;
  return getBrandEnvValue(brand, "GATEWAY_TOKEN") || process.env.WHATSAPP_GATEWAY_TOKEN || null;
}
