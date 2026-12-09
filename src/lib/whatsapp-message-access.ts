import { createClient } from "@supabase/supabase-js";
import { canReadSupport, isReadOnlyMonitor, type SessionPayload } from "@/lib/session";
import { isSupportInstance } from "@/lib/whatsapp-support";
import { filterPhonesOwnedByAgent } from "@/lib/customer-owners-db";
import { isWhatsAppLidPhone } from "@/lib/whatsappPhoneUtils";

/** One stored message, as the edit and reaction routes need it. */
export type StoredMessage = {
  id: string;
  customer_phone: string;
  body: string | null;
  direction: string | null;
  status: string | null;
  wa_message_id: string | null;
  created_at: string;
  raw_payload: Record<string, unknown> | null;
};

type Access =
  | { ok: true; message: StoredMessage; username: string }
  | { ok: false; status: number; error: string };

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** A manager sees every conversation (the same test the inbox list applies). */
export function isInboxManager(session: SessionPayload | null): boolean {
  if (!session) return false;
  const r = String(session.r || "").toLowerCase();
  const ar = String(session.ar || "").toLowerCase();
  return r === "admin" || r === "manager" || ar === "manager" || ar === "supervisor";
}

/**
 * Load a message by its id and decide whether this caller may act on it (edit,
 * react). The rule is the inbox's own: a message on the support line only for
 * whoever may read support; otherwise a manager, or the agent who owns the
 * customer, or the agent who sent this very message. Decided on the verified
 * session, never on anything the browser sent.
 */
export async function loadMessageForAction(
  session: SessionPayload | null,
  messageId: unknown,
): Promise<Access> {
  if (!session?.u) return { ok: false, status: 401, error: "unauthorized" };
  if (isReadOnlyMonitor(session)) {
    return { ok: false, status: 403, error: "وضع المتابعة فقط — لا يمكنك التعديل" };
  }
  const id = String(messageId || "").trim();
  if (!id || id.startsWith("tmp-")) return { ok: false, status: 400, error: "message id is required" };

  const supabase = admin();
  if (!supabase) return { ok: false, status: 500, error: "supabase env missing" };

  const { data, error } = await supabase
    .from("whatsapp_messages")
    .select("id, customer_phone, body, direction, status, wa_message_id, created_at, raw_payload")
    .eq("id", id)
    .maybeSingle();
  if (error) return { ok: false, status: 500, error: error.message };
  if (!data) return { ok: false, status: 404, error: "الرسالة مش موجودة" };

  const message = data as StoredMessage;
  const username = String(session.u).toLowerCase();
  const rp = message.raw_payload || {};
  const sentByMe = String(rp.sent_by || "").toLowerCase() === username;

  if (isSupportInstance(rp.instance)) {
    if (canReadSupport(session) || sentByMe) return { ok: true, message, username };
    return { ok: false, status: 403, error: "المحادثة دي مش متاحة ليك" };
  }
  if (isInboxManager(session) || sentByMe) return { ok: true, message, username };

  const owned = await filterPhonesOwnedByAgent(username, [message.customer_phone]).catch(() => new Set<string>());
  if (owned.size > 0) return { ok: true, message, username };
  return { ok: false, status: 403, error: "المحادثة دي مش بتاعتك" };
}

/**
 * The chat address of a stored message, for when Evolution cannot tell us the
 * exact key it stored: a group's own jid, an unresolved customer's lid, or the
 * phone — the same choice mark-read makes.
 */
export function chatJidFor(message: StoredMessage): string {
  const rp = message.raw_payload || {};
  if (typeof rp.jid === "string" && rp.jid.includes("@")) return rp.jid;
  if (typeof rp.lid === "string" && rp.lid.includes("@")) return rp.lid;
  const phone = String(message.customer_phone || "");
  const digits = phone.replace(/\D/g, "");
  return isWhatsAppLidPhone(phone) ? `${digits}@lid` : `${digits}@s.whatsapp.net`;
}
