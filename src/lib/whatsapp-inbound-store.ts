import {
  insertWhatsAppMessage,
  updateWhatsAppConversationById,
  upsertWhatsAppConversation,
  type WhatsAppMessageInsert,
} from "@/lib/whatsapp-messages-db";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import { saveLidMappingFromOutboundMessage } from "@/lib/whatsapp-lid-mapping";

type InboundEventInput = Omit<WhatsAppMessageInsert, "direction"> & {
  brand?: CallCenterBrand | null;
};
type OutboundEventInput = Omit<WhatsAppMessageInsert, "direction"> & {
  lead_id?: string | null;
  call_id?: string | null;
  agent_id?: string | null;
  brand?: CallCenterBrand | null;
};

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

  const conversationResult = input.conversation_id
    ? await updateWhatsAppConversationById({
        conversation_id: input.conversation_id,
        customer_phone: input.customer_phone,
        last_message: body,
        last_message_at: createdAt,
        incrementUnread: true,
      })
    : await upsertWhatsAppConversation({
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
    // Keep the reply on the same conversation the customer wrote to. Without
    // this an outbound support reply would land on the customer's sales thread.
    instance: (input.raw_payload as { instance?: string } | null)?.instance ?? null,
  });

  await saveLidMappingFromOutboundMessage({
    customer_phone: input.customer_phone,
    wa_message_id: input.wa_message_id ?? null,
    conversation_id: input.conversation_id ?? null,
    lead_id: input.lead_id ?? null,
    call_id: input.call_id ?? null,
    agent_id: input.agent_id ?? null,
  });

  return {
    message: messageResult.data,
    conversation: conversationResult.data,
    messageError: messageResult.error,
    conversationError: conversationResult.error,
  };
}
