export const SANAD_WHATSAPP_DEFAULT_MESSAGE = `سعدنا بحديثنا معك اليوم. في سند، بنكَبّر بيك!
عشان تتابع أثر خيرك في أي وقت، حمل تطبيقنا من هنا: https://appsanad.com/
استخدام التطبيق:

تصفح المشاريع المتاحة.

اختر ما يلمس قلبك.

اضغط 'تبرع' وساهم في التغيير.
دمت سنداً لمن يحتاج.`;

export type SendWhatsAppAfterCallPayload = {
  phone: string;
  callId?: string;
  leadId?: string;
  agentId?: string;
  agentName?: string;
  customerName?: string;
  message?: string;
};

export type SendWhatsAppAfterCallResult = {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
};

export async function sendWhatsAppAfterCall(payload: SendWhatsAppAfterCallPayload) {
  const response = await fetch("/api/whatsapp/send-after-call", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = (await response.json()) as SendWhatsAppAfterCallResult;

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
