import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export type WhatsAppMessageInsert = {
  customer_phone: string;
  body: string;
  direction: "inbound" | "outbound";
  status?: string | null;
  wa_message_id?: string | null;
  conversation_id?: string | null;
  created_at?: string;
  raw_payload?: Record<string, unknown> | null;
  brand?: CallCenterBrand | null;
};

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function normalizeInboundDirection(value: string | null | undefined) {
  const direction = String(value || "").trim().toLowerCase();
  return direction === "inbound" || direction === "incoming" || direction === "in";
}

export async function insertWhatsAppMessage(input: WhatsAppMessageInsert) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  const customerPhone =
    normalizeWhatsAppPhone(input.customer_phone) || String(input.customer_phone || "").trim();

  if (!customerPhone) {
    return { data: null, error: { message: "customer_phone is required" } };
  }

  const rawPayload = {
    ...(input.raw_payload || {}),
    ...(input.brand ? { brand: input.brand } : {}),
  };

  const row = {
    customer_phone: customerPhone,
    body: String(input.body || "").trim() || "(no text)",
    direction: input.direction,
    status: input.status ?? (input.direction === "inbound" ? "received" : "sent"),
    wa_message_id: input.wa_message_id ?? null,
    conversation_id: input.conversation_id ?? null,
    created_at: input.created_at ?? new Date().toISOString(),
    raw_payload: Object.keys(rawPayload).length ? rawPayload : null,
  };

  if (row.wa_message_id) {
    const { data: existing } = await supabase
      .from("whatsapp_messages")
      .select("id")
      .eq("wa_message_id", row.wa_message_id)
      .maybeSingle();

    if (existing?.id) {
      return { data: existing, error: null, duplicate: true as const };
    }
  }

  return supabase.from("whatsapp_messages").insert(row).select("*").single();
}

export async function listRecentInboundMessages(params: {
  since?: string;
  limit?: number;
  brand?: CallCenterBrand | null;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  let query = supabase
    .from("whatsapp_messages")
    .select(
      "id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id",
    )
    .in("direction", ["inbound", "Inbound", "INBOUND", "incoming", "Incoming"])
    .order("created_at", { ascending: false })
    .limit(params.limit ?? 50);

  if (params.since) {
    query = query.gt("created_at", params.since);
  }
  if (params.brand) {
    query = query.eq("raw_payload->>brand", params.brand);
  }

  const primary = await query;
  if (primary.error) {
    return primary;
  }

  if ((primary.data || []).length > 0) {
    return primary;
  }

  let fallback = supabase
    .from("whatsapp_messages")
    .select(
      "id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id",
    )
    .order("created_at", { ascending: false })
    .limit(params.limit ?? 100);

  if (params.since) {
    fallback = fallback.gt("created_at", params.since);
  }
  if (params.brand) {
    fallback = fallback.eq("raw_payload->>brand", params.brand);
  }

  const { data, error } = await fallback;
  if (error) {
    return { data: null, error };
  }

  const inboundOnly = (data || []).filter((row) =>
    normalizeInboundDirection(String(row.direction || "")),
  );

  return { data: inboundOnly, error: null };
}

export async function listRecentOutboundForLidMap(limit = 500) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { data: [], error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };
  }

  return supabase
    .from("whatsapp_messages")
    .select(
      "id, customer_phone, body, created_at, conversation_id, direction, status, wa_message_id",
    )
    .eq("direction", "outbound")
    .order("created_at", { ascending: false })
    .limit(limit);
}

export type WhatsAppConversationRow = {
  id: string;
  customer_phone: string;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number | null;
  updated_at: string;
};

/** Gateway saves inbound replies here (not call_whatsapp_notifications). */
export async function listUnreadWhatsAppConversations(params?: { limit?: number }) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  return supabase
    .from("whatsapp_conversations")
    .select("id, customer_phone, last_message, last_message_at, unread_count, updated_at")
    .gt("unread_count", 0)
    .order("last_message_at", { ascending: false })
    .limit(params?.limit ?? 50);
}

export async function markWhatsAppConversationRead(conversationId: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  return supabase
    .from("whatsapp_conversations")
    .update({ unread_count: 0 })
    .eq("id", conversationId)
    .select("id, unread_count")
    .maybeSingle();
}

/**
 * Mark a conversation read by phone (agents open a thread by phone, not id). This
 * is what stops the inbound popup from re-appearing for a conversation the agent
 * already opened — once read, unread_count is 0 and it no longer surfaces.
 */
export async function markWhatsAppConversationReadByPhone(phoneInput: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" } };
  }
  const normalized = normalizeWhatsAppPhone(phoneInput) || String(phoneInput || "").replace(/\D/g, "");
  const digits = normalized.replace(/\D/g, "");
  const candidates = Array.from(new Set([normalized, digits].filter(Boolean)));
  if (!candidates.length) {
    return { data: null, error: { message: "phone is required" } };
  }
  return supabase
    .from("whatsapp_conversations")
    .update({ unread_count: 0 })
    .in("customer_phone", candidates)
    .select("id, unread_count");
}

export async function updateWhatsAppConversationById(params: {
  conversation_id: string;
  customer_phone?: string;
  last_message: string;
  last_message_at: string;
  incrementUnread?: boolean;
  /** Who sent it — see upsertWhatsAppConversation. */
  direction?: string | null;
  status?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  const { data: existing, error: lookupError } = await supabase
    .from("whatsapp_conversations")
    .select("id, unread_count")
    .eq("id", params.conversation_id)
    .maybeSingle();

  if (lookupError) {
    return { data: null, error: lookupError };
  }

  if (!existing?.id) {
    return upsertWhatsAppConversation({
      customer_phone: params.customer_phone || "",
      last_message: params.last_message,
      last_message_at: params.last_message_at,
      incrementUnread: params.incrementUnread,
      direction: params.direction,
      status: params.status,
    });
  }

  const unreadCount = params.incrementUnread
    ? Number(existing.unread_count || 0) + 1
    : Number(existing.unread_count || 0);

  return supabase
    .from("whatsapp_conversations")
    .update({
      last_message: params.last_message,
      last_message_at: params.last_message_at,
      last_message_direction: params.direction ?? null,
      last_message_status: params.status ?? null,
      unread_count: unreadCount,
      updated_at: params.last_message_at,
      status: "open",
      ...(params.customer_phone
        ? {
            customer_phone:
              normalizeWhatsAppPhone(params.customer_phone) ||
              String(params.customer_phone || "").trim(),
          }
        : {}),
    })
    .eq("id", existing.id)
    .select("*")
    .single();
}

/**
 * Update a sent message's delivery status from a WhatsApp receipt (messages.update).
 * Maps Baileys/Evolution ack states to our own: sent → delivered → read. Only ever
 * advances the status (a late SERVER_ACK must not undo a READ already recorded).
 */
const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

/**
 * `failed` sits outside the ladder on purpose. It is not a later stage of delivery —
 * it is Meta saying the message will never arrive, and it must be allowed to overwrite
 * a `sent` that is already recorded. Nothing overwrites a failure afterwards.
 */

/**
 * Pin an emoji REACTION onto an existing message (WhatsApp-style). A reaction is not
 * a chat message, so we never insert a bubble for it — we attach it to the message it
 * points at. An empty emoji means the customer removed their reaction.
 */
export async function setMessageReaction(waMessageId: string, emoji: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase || !waMessageId) return { ok: false };

  const { data: existing } = await supabase
    .from("whatsapp_messages")
    .select("id, raw_payload")
    .eq("wa_message_id", waMessageId)
    .maybeSingle();
  if (!existing?.id) return { ok: false };

  const rp = (existing.raw_payload || {}) as Record<string, unknown>;
  const clean = String(emoji || "").trim();
  const next = { ...rp } as Record<string, unknown>;
  if (clean) next.reaction = clean;
  else delete next.reaction;

  await supabase.from("whatsapp_messages").update({ raw_payload: next }).eq("id", existing.id);
  return { ok: true };
}

export async function updateMessageStatusByWaId(
  waMessageId: string,
  waStatus: string,
  /**
   * Meta's reason, present only on a failure. Stored on the message so the agent
   * reads WHY it did not arrive — "failed" on its own sends them to ask IT, which
   * is exactly the trip this is meant to save.
   */
  error?: { code?: number | null; title?: string | null; detail?: string | null } | null,
) {
  const supabase = getSupabaseAdmin();
  if (!supabase || !waMessageId) return;

  const s = String(waStatus || "").toUpperCase();
  const mapped =
    s === "READ" || s === "PLAYED"
      ? "read"
      : s === "DELIVERY_ACK" || s === "DELIVERED"
        ? "delivered"
        : s === "SERVER_ACK" || s === "SENT"
          ? "sent"
          : s === "FAILED" || s === "ERROR" || s === "UNDELIVERED"
            ? "failed"
            : null;
  if (!mapped) return;

  const { data: existing } = await supabase
    .from("whatsapp_messages")
    .select("id, status, raw_payload, customer_phone, created_at")
    .eq("wa_message_id", waMessageId)
    .maybeSingle();
  if (!existing?.id) return;

  // A failure always wins — except over another failure, which would only overwrite
  // the first reason with the same one. Everything else climbs the ladder and never
  // moves backwards (a late SERVER_ACK must not undo a READ already recorded).
  if (mapped === "failed") {
    if (existing.status === "failed") return;
  } else if ((STATUS_RANK[String(existing.status)] || 0) >= STATUS_RANK[mapped]) {
    return;
  }

  const patch: { status: string; raw_payload?: Record<string, unknown> } = { status: mapped };
  if (mapped === "failed" && (error?.code || error?.title || error?.detail)) {
    patch.raw_payload = {
      ...((existing.raw_payload as Record<string, unknown> | null) || {}),
      failure: { code: error.code ?? null, title: error.title ?? null, detail: error.detail ?? null },
    };
  }
  await supabase.from("whatsapp_messages").update(patch).eq("id", existing.id);

  // Carry the new tick onto the conversation row as well, but ONLY while this is
  // still the last message — otherwise a late read receipt for an older message
  // would relabel a newer one. Matching on last_message_at does that in a single
  // statement: if a newer message has landed, the timestamps no longer agree and
  // the update touches nothing.
  if (existing.customer_phone && existing.created_at) {
    await supabase
      .from("whatsapp_conversations")
      .update({ last_message_status: mapped })
      .eq("customer_phone", existing.customer_phone)
      .eq("last_message_at", existing.created_at)
      .eq("last_message_direction", "outbound");
  }
}

export async function upsertWhatsAppConversation(params: {
  customer_phone: string;
  last_message: string;
  last_message_at: string;
  incrementUnread?: boolean;
  /**
   * Which of OUR numbers this conversation belongs to (Evolution instance). A
   * customer holds ONE conversation per number, which is what keeps the Birdie
   * Tech Support line separate from the sales lines. Omitted for legacy callers.
   */
  instance?: string | null;
  /** True for WhatsApp group chats — routed to the separate Groups tab. */
  isGroup?: boolean;
  /**
   * Who sent this last message, and how far it got. Stored on the conversation so
   * the list can show it without reading the thread — an agent scanning 200 rows
   * could not tell their own last line from the customer's.
   */
  direction?: string | null;
  status?: string | null;
}) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  const customerPhone =
    normalizeWhatsAppPhone(params.customer_phone) || String(params.customer_phone || "").trim();

  if (!customerPhone) {
    return { data: null, error: { message: "customer_phone is required" } };
  }

  const instance = String(params.instance || "").trim().toLowerCase() || null;

  let lookup = supabase
    .from("whatsapp_conversations")
    .select("id, unread_count")
    .eq("customer_phone", customerPhone);

  // Scope the match to this number so a support thread never lands on (or
  // overwrites) the same customer's sales thread. Legacy callers that pass no
  // instance keep the old behaviour: the row without a number.
  lookup = instance ? lookup.eq("instance", instance) : lookup.is("instance", null);

  const { data: existing, error: lookupError } = await lookup.maybeSingle();

  if (lookupError) {
    return { data: null, error: lookupError };
  }

  if (existing?.id) {
    const unreadCount = params.incrementUnread
      ? Number(existing.unread_count || 0) + 1
      : Number(existing.unread_count || 0);

    return supabase
      .from("whatsapp_conversations")
      .update({
        last_message: params.last_message,
        last_message_at: params.last_message_at,
        last_message_direction: params.direction ?? null,
        last_message_status: params.status ?? null,
        unread_count: unreadCount,
        updated_at: params.last_message_at,
        status: "open",
      })
      .eq("id", existing.id)
      .select("*")
      .single();
  }

  return supabase
    .from("whatsapp_conversations")
    .insert({
      customer_phone: customerPhone,
      last_message: params.last_message,
      last_message_at: params.last_message_at,
      last_message_direction: params.direction ?? null,
      last_message_status: params.status ?? null,
      unread_count: params.incrementUnread ? 1 : 0,
      status: "open",
      updated_at: params.last_message_at,
      instance,
      ...(params.isGroup ? { is_group: true } : {}),
    })
    .select("*")
    .single();
}

/**
 * Fill in a conversation's display name only when it is still blank. Used for
 * WhatsApp groups, whose name (subject) is fetched from Evolution after the
 * first message lands — without this a group shows as its raw numeric id.
 */
export async function setConversationNameIfEmpty(
  customerPhone: string,
  instance: string | null,
  name: string,
) {
  const supabase = getSupabaseAdmin();
  const clean = String(name || "").trim();
  if (!supabase || !clean) return;
  const phone =
    normalizeWhatsAppPhone(customerPhone) || String(customerPhone || "").trim();
  if (!phone) return;
  const inst = String(instance || "").trim().toLowerCase() || null;
  let q = supabase
    .from("whatsapp_conversations")
    .update({ customer_name: clean })
    .eq("customer_phone", phone)
    .is("customer_name", null);
  q = inst ? q.eq("instance", inst) : q.is("instance", null);
  await q;
}
