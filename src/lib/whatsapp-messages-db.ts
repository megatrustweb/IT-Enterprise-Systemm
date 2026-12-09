import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { CallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { isSupportTeam, SUPPORT_INSTANCE } from "@/lib/whatsapp-support";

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

/**
 * WhatsApp sometimes addresses a contact by an opaque numeric id (a @lid)
 * instead of a real phone number — mainly leftovers from an imported/legacy
 * channel (Evolution stamps the inbound payload with a `lid` field when this
 * happens). Re-sending a campaign to one of those still "succeeds" (WhatsApp
 * accepts the id), but it creates a conversation with no name, no number
 * anyone can call, and nobody to assign it to: pure noise in the working
 * inbox.
 *
 * The id itself can't be told apart from a real phone number by its shape —
 * one of these happened to read as a plausible Indonesian mobile number by
 * pure coincidence (62 + 11 digits) — so this checks history instead: has
 * WhatsApp ever actually flagged this exact number as a @lid for us before.
 */
async function wasEverFlaggedAsWhatsAppLid(
  supabase: SupabaseClient,
  phone: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("whatsapp_messages")
    .select("id")
    .eq("customer_phone", phone)
    .not("raw_payload->>lid", "is", null)
    .limit(1);
  return Boolean(data?.length);
}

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
  /** The line the chat is on; lets each reader see only their own line(s). */
  instance?: string | null;
};

function unreadConversationsQuery(supabase: SupabaseClient, limit: number) {
  return supabase
    .from("whatsapp_conversations")
    .select("id, customer_phone, last_message, last_message_at, unread_count, updated_at, instance")
    .gt("unread_count", 0)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(limit);
}

/**
 * The unread list is the same for every caller, and every open dashboard asks
 * for it every few seconds to drive the inbound popups: about half of all
 * requests to the app on 2026-11-19. So it is shared for 3 s. It is forgotten
 * the moment a conversation is marked read (below), so a chat the agent just
 * opened never pops up again from a stale copy. Errors are never cached.
 * Per process: with several workers another worker's copy can lag by up to 3 s.
 */
const UNREAD_TTL_MS = 3_000;
let unreadCache: {
  at: number;
  limit: number;
  result: Awaited<ReturnType<typeof unreadConversationsQuery>>;
} | null = null;

// Bumped on every forget, so a query that was already running when a chat was
// marked read cannot put the pre-read list back into the cache.
let unreadGen = 0;
function forgetUnreadCache() {
  unreadCache = null;
  unreadGen += 1;
}

/** Gateway saves inbound replies here (not call_whatsapp_notifications). */
export async function listUnreadWhatsAppConversations(params?: { limit?: number }) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  const limit = params?.limit ?? 50;
  if (unreadCache && unreadCache.limit === limit && Date.now() - unreadCache.at < UNREAD_TTL_MS) {
    return unreadCache.result;
  }
  const gen = unreadGen;
  const result = await unreadConversationsQuery(supabase, limit);
  if (!result.error && gen === unreadGen) unreadCache = { at: Date.now(), limit, result };
  return result;
}

/**
 * Mark one conversation read by its id. `scope` (see readScopeForReader) keeps a
 * reader to their own line(s): on 2 Dec 2026 a sales agent's inbound alert, which
 * reads by id, cleared a customer's SUPPORT chat 3 s after he wrote, so support
 * never saw it as unread. Out of scope = nothing changes (data null, no error).
 */
export async function markWhatsAppConversationRead(conversationId: string, scope?: ReadScope) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  let query = supabase
    .from("whatsapp_conversations")
    .update({ unread_count: 0 })
    .eq("id", conversationId);
  const only = String(scope?.onlyInstance || "").trim().toLowerCase();
  const except = String(scope?.exceptInstance || "").trim().toLowerCase();
  if (only) query = query.eq("instance", only);
  else if (except) query = query.or(`instance.is.null,instance.neq.${except}`);
  const result = await query.select("id, unread_count").maybeSingle();
  forgetUnreadCache();
  return result;
}

/** Which of a phone's conversations a "mark read" may clear. */
export type ReadScope = { onlyInstance?: string | null; exceptInstance?: string | null };

/** Is a chat on this line inside the reader's scope (same rule as the queries)? */
export function lineInReadScope(instance: string | null | undefined, scope?: ReadScope): boolean {
  if (!scope) return true;
  const line = String(instance || "").trim().toLowerCase();
  const only = String(scope.onlyInstance || "").trim().toLowerCase();
  const except = String(scope.exceptInstance || "").trim().toLowerCase();
  if (only) return line === only;
  if (except) return line !== except;
  return true;
}

/**
 * The rows a reader's "mark read" may reach, decided by WHO is reading.
 *
 * One customer can hold a support conversation and a sales one under the same
 * phone (117 of 215 support customers did in the week to 24 Nov 2026). Clearing
 * by phone alone let a sales agent with the sales chat open (it re-marks itself
 * every 12 s) silently clear the support team's badge, and the other way round.
 * So the support team clears only the support row, everyone else clears every
 * row except it, and the system admin, who reads both, keeps the old reach.
 */
export function readScopeForReader(team: unknown, loginRole: unknown): ReadScope | undefined {
  if (isSupportTeam(team)) return { onlyInstance: SUPPORT_INSTANCE };
  if (String(loginRole || "").trim().toLowerCase() === "admin") return undefined;
  return { exceptInstance: SUPPORT_INSTANCE };
}

/**
 * Mark a conversation read by phone (agents open a thread by phone, not id). This
 * is what stops the inbound popup from re-appearing for a conversation the agent
 * already opened — once read, unread_count is 0 and it no longer surfaces.
 * `scope` limits it to the reader's own line(s) — see readScopeForReader.
 */
export async function markWhatsAppConversationReadByPhone(phoneInput: string, scope?: ReadScope) {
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
  // Only rows that are actually unread. An open chat calls this every 12 s, and an
  // update that sets 0 over 0 still writes a new row version every time.
  let query = supabase
    .from("whatsapp_conversations")
    .update({ unread_count: 0 })
    .in("customer_phone", candidates)
    .gt("unread_count", 0);
  const only = String(scope?.onlyInstance || "").trim().toLowerCase();
  const except = String(scope?.exceptInstance || "").trim().toLowerCase();
  if (only) query = query.eq("instance", only);
  // A row with no instance (legacy) is "not the excluded line" too; a bare neq
  // would skip it, because NULL <> 'x' is not true in SQL.
  else if (except) query = query.or(`instance.is.null,instance.neq.${except}`);
  const result = await query.select("id, unread_count");
  if (result.data?.length) forgetUnreadCache();
  return result;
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

  // We just answered, so whatever was pending from the customer is addressed —
  // an outbound message always clears the badge, never merely "doesn't add to
  // it". Without this, a reply sent while a fresh inbound had bumped the count
  // back up (typed a reply while the customer sent one more line) left the
  // conversation looking unanswered forever: nothing after the reply ever
  // zeroes it again except re-opening a thread that is already open.
  const unreadCount = params.direction === "outbound"
    ? 0
    : params.incrementUnread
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

/**
 * OUR reaction on a message — kept apart from the customer's (`reaction`), so the
 * bubble can show both, the way WhatsApp does. `by` is the agent who chose it
 * from the system; a reaction made on the line's own phone arrives with none.
 * An empty emoji takes it back.
 */
export async function setAgentReaction(waMessageId: string, emoji: string, by?: string | null) {
  const supabase = getSupabaseAdmin();
  if (!supabase || !waMessageId) return { ok: false };

  const { data: existing } = await supabase
    .from("whatsapp_messages")
    .select("id, raw_payload")
    .eq("wa_message_id", waMessageId)
    .maybeSingle();
  if (!existing?.id) return { ok: false };

  const next = { ...((existing.raw_payload || {}) as Record<string, unknown>) };
  const clean = String(emoji || "").trim();
  if (clean) {
    // The echo of a reaction the system just sent carries no agent: keep the
    // name the system recorded instead of wiping it.
    if (by) next.agent_reaction_by = by;
    else if (next.agent_reaction !== clean) delete next.agent_reaction_by;
    next.agent_reaction = clean;
    next.agent_reaction_at = new Date().toISOString();
  } else {
    delete next.agent_reaction;
    delete next.agent_reaction_by;
    delete next.agent_reaction_at;
  }

  await supabase.from("whatsapp_messages").update({ raw_payload: next }).eq("id", existing.id);
  return { ok: true };
}

/**
 * Record an edit of a message: the new text becomes the body, and the message
 * keeps when it was edited, by whom, and the text it was first sent with (so a
 * changed price or promise can still be read later). The conversation's preview
 * follows when this was its last message.
 */
export async function applyMessageEdit(
  waMessageId: string,
  text: string,
  meta?: { by?: string | null },
) {
  const supabase = getSupabaseAdmin();
  const clean = String(text || "").trim();
  if (!supabase || !waMessageId || !clean) return { ok: false as const, data: null };

  const { data: existing } = await supabase
    .from("whatsapp_messages")
    .select("id, body, customer_phone, raw_payload")
    .eq("wa_message_id", waMessageId)
    .maybeSingle();
  if (!existing?.id) return { ok: false as const, data: null };
  if (String(existing.body || "") === clean) return { ok: true as const, data: existing };

  const rp = { ...((existing.raw_payload || {}) as Record<string, unknown>) };
  const next = {
    ...rp,
    edited_at: new Date().toISOString(),
    ...(meta?.by ? { edited_by: meta.by } : {}),
    edit_count: Number(rp.edit_count || 0) + 1,
    original_body: typeof rp.original_body === "string" ? rp.original_body : String(existing.body || ""),
  };

  const result = await supabase
    .from("whatsapp_messages")
    .update({ body: clean, raw_payload: next })
    .eq("id", existing.id)
    .select("id, customer_phone, body, created_at, direction, status, wa_message_id, raw_payload")
    .maybeSingle();

  // The list's two-line preview, only where it still shows the old text.
  const instance = typeof rp.instance === "string" ? rp.instance : null;
  if (existing.customer_phone && existing.body) {
    let q = supabase
      .from("whatsapp_conversations")
      .update({ last_message: clean })
      .eq("customer_phone", existing.customer_phone)
      .eq("last_message", existing.body);
    if (instance) q = q.eq("instance", instance);
    await q.then(() => null, () => null);
  }

  return { ok: !result.error, data: result.data };
}

/**
 * "Mark as unread", inside the system only: WhatsApp is not told (the customer's
 * ticks stay as they are). The row the support inbox lists — one per line — goes
 * back to unread; opening the chat clears it the normal way. A row that is already
 * unread keeps its count.
 */
export async function markWhatsAppConversationUnread(phoneInput: string, instance: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" } };
  }
  const normalized = normalizeWhatsAppPhone(phoneInput) || String(phoneInput || "").replace(/\D/g, "");
  const digits = normalized.replace(/\D/g, "");
  const candidates = Array.from(new Set([normalized, digits].filter(Boolean)));
  if (!candidates.length || !instance) return { data: null, error: { message: "phone is required" } };

  const { data: rows, error } = await supabase
    .from("whatsapp_conversations")
    .select("id, unread_count")
    .in("customer_phone", candidates)
    .eq("instance", instance)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(1);
  if (error) return { data: null, error };
  const row = (rows || [])[0] as { id: string; unread_count: number | null } | undefined;
  if (!row) return { data: null, error: { message: "conversation not found" } };
  if (Number(row.unread_count || 0) > 0) return { data: row, error: null };

  const result = await supabase
    .from("whatsapp_conversations")
    .update({ unread_count: 1 })
    .eq("id", row.id)
    .select("id, unread_count")
    .maybeSingle();
  forgetUnreadCache();
  return result;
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

/**
 * The address to send to for a conversation that WhatsApp identifies by a @lid.
 *
 * We store the lid's digits in customer_phone so every existing join keeps
 * working, and the full jid on the message. Sending needs the full jid back:
 * the digits alone are rejected by WhatsApp, and are not a phone number no
 * matter how much they look like one.
 *
 * Returns null for an ordinary conversation, which is the common case.
 */
/**
 * Which of our numbers this customer last wrote to.
 *
 * A reply has to leave from the line the customer is actually on. The clients
 * were trusted to say which — and the web inbox does — but the phone app and the
 * lead-page reply box do not, so the server fell back to the brand's default
 * line and answered a customer on a number they had never seen. On the official
 * API that fails outright: error 131047, "re-engagement message", because no
 * conversation window exists on that number. Two live replies were lost that way
 * before this existed.
 *
 * So the question is answered here instead of being asked of the caller: the
 * newest INBOUND message wins, because that is where the customer is waiting.
 */
export async function lastInboundLineFor(customerPhone: string): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data } = await supabase
    .from("whatsapp_messages")
    .select("raw_payload")
    .eq("customer_phone", customerPhone)
    .in("direction", ["inbound", "Inbound", "INBOUND", "incoming", "Incoming"])
    .not("raw_payload->>instance", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const line = (data as { raw_payload?: { instance?: string } } | null)?.raw_payload?.instance;
  return line ? String(line).trim().toLowerCase() : null;
}

export async function lidAddressForConversation(
  customerPhone: string,
  instance: string,
): Promise<string | null> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return null;
  const { data } = await supabase
    .from("whatsapp_messages")
    .select("raw_payload")
    .eq("customer_phone", customerPhone)
    .eq("raw_payload->>instance", instance)
    .not("raw_payload->>lid", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const lid = (data as { raw_payload?: { lid?: string } } | null)?.raw_payload?.lid;
  return lid ? String(lid) : null;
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
  /**
   * Leave the unread badge exactly as it is. For an outbound message that is not
   * an answer — the line's automatic greeting — which must not make a customer
   * nobody has read yet look read.
   */
  keepUnread?: boolean;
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
    .select("id, unread_count, status")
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
    // Same rule as updateWhatsAppConversationById: our own outbound message
    // always zeroes the badge, since there is nothing left unanswered by the
    // time it went out. An automatic greeting (keepUnread) is not an answer.
    const unreadCount = params.keepUnread
      ? Number(existing.unread_count || 0)
      : params.direction === "outbound"
        ? 0
        : params.incrementUnread
          ? Number(existing.unread_count || 0) + 1
          : Number(existing.unread_count || 0);

    // A real reply (inbound) always reopens the conversation. Another outbound
    // touch on a conversation we already archived as an opaque id (a repeat
    // campaign hitting the same @lid) should not quietly undo that — only a
    // genuine customer message earns a place back in the working inbox.
    const nextStatus =
      params.direction === "outbound" && existing.status === "archived" ? "archived" : "open";

    return supabase
      .from("whatsapp_conversations")
      .update({
        last_message: params.last_message,
        last_message_at: params.last_message_at,
        last_message_direction: params.direction ?? null,
        last_message_status: params.status ?? null,
        unread_count: unreadCount,
        updated_at: params.last_message_at,
        status: nextStatus,
      })
      .eq("id", existing.id)
      .select("*")
      .single();
  }

  const initialStatus =
    params.direction === "outbound" &&
    !params.isGroup &&
    (await wasEverFlaggedAsWhatsAppLid(supabase, customerPhone))
      ? "archived"
      : "open";

  return supabase
    .from("whatsapp_conversations")
    .insert({
      customer_phone: customerPhone,
      last_message: params.last_message,
      last_message_at: params.last_message_at,
      last_message_direction: params.direction ?? null,
      last_message_status: params.status ?? null,
      unread_count: params.incrementUnread ? 1 : 0,
      status: initialStatus,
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
