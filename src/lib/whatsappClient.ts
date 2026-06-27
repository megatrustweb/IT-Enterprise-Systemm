export type SendWhatsAppPayload = {
  phone: string;
  callId?: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
  message?: string;
};

export async function sendWhatsAppAfterCall(payload: SendWhatsAppPayload) {
  const response = await fetch("/api/whatsapp/send-after-call", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.error || "Failed to send WhatsApp message");
  }

  return result;
}

export async function sendManualWhatsApp(payload: {
  phone: string;
  message: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
}) {
  const response = await fetch("/api/whatsapp/manual-send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json();

  if (!response.ok || !result.ok) {
    throw new Error(result.error || "Failed to send WhatsApp message");
  }

  return result;
}

export function resolveWhatsAppCustomerName(
  customerName: string | undefined,
  skipGenericTitles: string[],
) {
  const trimmed = customerName?.trim();
  if (!trimmed) return undefined;
  if (skipGenericTitles.some((title) => trimmed === title)) return undefined;
  return trimmed;
}
