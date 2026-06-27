import {
  insertWhatsAppMessage,
  upsertWhatsAppConversation,
  type WhatsAppMessageInsert,
} from "@/lib/whatsapp-messages-db";

type InboundEventInput = Omit<WhatsAppMessageInsert, "direction">;
type OutboundEventInput = Omit<WhatsAppMessageInsert, "direction">;

export async function saveWhatsAppInboundEvent(input: InboundEventInput) {
  const createdAt = input.created_at ?? new Date().toISOString();
  const body = String(input.body || "").trim() || "(no text)";

  const messageResult = await insertWhatsAppMessage({
    ...input,
    body,
    direction: "inbound",
    status: input.status ?? "received",
    created_at: createdAt,
  });

  const conversationResult = await upsertWhatsAppConversation({
    customer_phone: input.customer_phone,
    last_message: body,
    last_message_at: createdAt,
    incrementUnread: true,
  });

  return {
    message: messageResult.data,
    conversation: conversationResult.data,
    messageError: messageResult.error,
    conversationError: conversationResult.error,
  };
}

export async function saveWhatsAppOutboundEvent(input: OutboundEventInput) {
  const createdAt = input.created_at ?? new Date().toISOString();
  const body = String(input.body || "").trim() || "(no text)";

  const messageResult = await insertWhatsAppMessage({
    ...input,
    body,
    direction: "outbound",
    status: input.status ?? "sent",
    created_at: createdAt,
  });

  const conversationResult = await upsertWhatsAppConversation({
    customer_phone: input.customer_phone,
    last_message: body,
    last_message_at: createdAt,
    incrementUnread: false,
  });

  return {
    message: messageResult.data,
    conversation: conversationResult.data,
    messageError: messageResult.error,
    conversationError: conversationResult.error,
  };
}
