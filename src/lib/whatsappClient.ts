export type SendWhatsAppPayload = {
  phone: string;
  callId?: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
  message?: string;
  brand?: "birdie" | "sanad";
};

export async function sendWhatsAppAfterCall(payload: SendWhatsAppPayload) {
  const response = await fetch("/api/whatsapp/send-after-call", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const text = await response.text();
  let result: { ok?: boolean; error?: string } | null = null;

  try {
    result = text ? JSON.parse(text) : null;
  } catch {
    throw new Error(
      `WhatsApp API returned non-JSON response (${response.status}): ${text.slice(0, 200)}`,
    );
  }

  if (!response.ok || !result?.ok) {
    throw new Error(result?.error || "Failed to send WhatsApp message");
  }

  return result;
}

export async function sendManualWhatsApp(payload: {
  phone: string;
  message?: string;
  mediaBase64?: string;
  mimeType?: string;
  filename?: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
  brand?: "birdie" | "sanad";
  voiceNote?: boolean;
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
