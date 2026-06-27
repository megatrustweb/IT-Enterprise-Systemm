export function getWhatsAppInboundWebhookUrl() {
  const explicit = process.env.WHATSAPP_INBOUND_WEBHOOK_URL?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, "");
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  if (appUrl) {
    return `${appUrl}/api/whatsapp/inbound/webhook`;
  }

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) {
    return `https://${vercelUrl}/api/whatsapp/inbound/webhook`;
  }

  return null;
}

export function getWhatsAppGatewayBaseUrl() {
  return process.env.WHATSAPP_GATEWAY_URL?.replace(/\/+$/, "") || null;
}
