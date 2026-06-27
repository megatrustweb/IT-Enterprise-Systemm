export function normalizeWhatsAppPhone(input: string) {
  const digits = String(input || "").replace(/\D/g, "");

  if (!digits) return "";

  if (digits.startsWith("01") && digits.length === 11) {
    return `2${digits}`;
  }

  if (digits.startsWith("05") && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }

  return digits;
}

export function looksLikeRealWhatsAppPhone(digits: string) {
  if (!digits) return false;

  if (digits.startsWith("20") && digits.length >= 12 && digits.length <= 13) {
    return true;
  }

  if (digits.startsWith("01") && digits.length === 11) {
    return true;
  }

  if (digits.startsWith("9665") && digits.length === 12) {
    return true;
  }

  if (digits.startsWith("05") && digits.length === 10) {
    return true;
  }

  return false;
}

export function isWhatsAppLidPhone(phone: string) {
  const normalized = normalizeWhatsAppPhone(phone);
  return Boolean(normalized) && !looksLikeRealWhatsAppPhone(normalized);
}

export function extractLidFromWaMessageId(waMessageId: string | null | undefined) {
  if (!waMessageId) return null;
  const match = waMessageId.match(/(\d+)@lid/i);
  return match ? match[1] : null;
}

export function getWhatsAppDateRange(dateValue: string) {
  const start = new Date(`${dateValue}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);

  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export type WhatsAppMessageRow = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  conversation_id?: string | null;
  direction: string;
  status?: string | null;
  wa_message_id?: string | null;
};

export function buildLidToPhoneMap(messages: WhatsAppMessageRow[]) {
  const map: Record<string, string> = {};

  for (const message of messages) {
    if (message.direction !== "outbound") continue;

    const phone = normalizeWhatsAppPhone(message.customer_phone);
    if (!phone || !looksLikeRealWhatsAppPhone(phone)) continue;

    const lid = extractLidFromWaMessageId(message.wa_message_id);
    if (lid) {
      map[lid] = phone;
    }
  }

  return map;
}

export function resolveConversationKey(
  customerPhone: string,
  lidToPhone: Record<string, string>,
) {
  const digits = String(customerPhone || "").replace(/\D/g, "");
  if (!digits) return "";

  const normalized = normalizeWhatsAppPhone(digits);

  if (looksLikeRealWhatsAppPhone(normalized)) {
    return normalized;
  }

  if (lidToPhone[digits]) {
    return lidToPhone[digits];
  }

  return digits;
}

export function formatWhatsAppPhoneLabel(phone: string) {
  if (isWhatsAppLidPhone(phone)) {
    return { isLid: true, label: phone };
  }

  return { isLid: false, label: phone };
}
