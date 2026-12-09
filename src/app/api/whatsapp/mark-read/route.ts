import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, isReadOnlyMonitor } from "@/lib/session";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone, isWhatsAppLidPhone } from "@/lib/whatsappPhoneUtils";
import { markInstanceMessagesRead, resolveSendInstance } from "@/lib/whatsapp-evolution";
import { isUnrestrictedInstance } from "@/lib/whatsapp-evolution-lines";
import { markCloudRead } from "@/lib/whatsapp-cloud";
import { getCloudNumberByKey, resolveCloudSendNumber } from "@/lib/whatsapp-cloud-numbers-db";
import { markWhatsAppConversationReadByPhone, readScopeForReader } from "@/lib/whatsapp-messages-db";
import { providerForBrand } from "@/lib/whatsapp-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/mark-read  { phone, brand? }
 *
 * "Seen", both halves — like WhatsApp phone + Web staying in sync:
 *   1) clears the conversation's unread counter (persisted → the app AND the
 *      desktop both drop the unread badge on their next load), and
 *   2) sends a WhatsApp read receipt so the customer sees the blue ✓✓.
 * Works on whichever backend is active (official Cloud API or Evolution).
 * Best-effort — never throws back to the caller.
 */
export async function POST(req: NextRequest) {
  try {
    // A read-only campaign monitor must NOT clear agents' unread badges or send
    // read receipts on their behalf — no-op (not an error, so the app doesn't break).
    const session = readSession(req);
    if (isReadOnlyMonitor(session)) return NextResponse.json({ ok: true, skipped: "read_only" });
    const body = await req.json().catch(() => null);
    const phone = String(body?.phone || "").trim();
    const brand = body?.brand ? normalizeCallCenterBrand(body.brand) : null;
    if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

    // (1) Clear the unread counter — this is what SYNCS across app + desktop.
    // Only on the reader's own line(s): opening the sales chat must not clear the
    // same customer's support chat, nor the other way round.
    await markWhatsAppConversationReadByPhone(phone, readScopeForReader(session?.t, session?.r)).catch(() => null);

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) return NextResponse.json({ ok: true, unreadCleared: true, skipped: "no-supabase" });
    const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const normalized = normalizeWhatsAppPhone(phone);
    const digits = normalized.replace(/\D/g, "");

    // Recent inbound messages — what we tell WhatsApp the agent has now seen.
    const { data } = await supabase
      .from("whatsapp_messages")
      .select("wa_message_id, customer_phone, raw_payload, created_at")
      .eq("direction", "inbound")
      .in("customer_phone", [normalized, digits])
      .not("wa_message_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(30);

    const rows = (data || []).filter((r) => r.wa_message_id);
    if (!rows.length) return NextResponse.json({ ok: true, unreadCleared: true, marked: false, count: 0 });

    // (2) Send the read receipt on the correct provider/number for this brand.
    if (providerForBrand(brand) === "cloud") {
      // The number this conversation is on (from the latest message), else by brand.
      const lastKey = (rows[0].raw_payload as { instance?: string } | null)?.instance || "";
      const number = (await getCloudNumberByKey(lastKey)) || (await resolveCloudSendNumber(brand, digits));
      if (!number) return NextResponse.json({ ok: true, unreadCleared: true, marked: false, reason: "no-number" });
      // Marking the latest inbound message read marks all earlier ones read too.
      const ok = await markCloudRead(number.phone_number_id, String(rows[0].wa_message_id)).catch(() => false);
      return NextResponse.json({ ok: true, unreadCleared: true, marked: ok, via: "cloud" });
    }

    // Mismon and Iboria customers get their receipt from their own line. The inbox
    // posts no brand, and the no-brand pool — where these lines used to be found —
    // no longer contains them. Every other line keeps exactly the old behaviour.
    const lastLine = String((rows[0].raw_payload as { instance?: string } | null)?.instance || "").toLowerCase();
    const instance = lastLine && isUnrestrictedInstance(lastLine) ? lastLine : await resolveSendInstance(brand, phone);
    if (!instance) return NextResponse.json({ ok: true, unreadCleared: true, marked: false, reason: "no-instance" });
    const lineRows = instance === lastLine
      ? rows.filter((r) => String((r.raw_payload as { instance?: string } | null)?.instance || "").toLowerCase() === lastLine)
      : rows;
    const keys = lineRows.map((r) => {
      const p = String(r.customer_phone || "").replace(/\D/g, "");
      const jid = isWhatsAppLidPhone(String(r.customer_phone || "")) ? `${p}@lid` : `${p}@s.whatsapp.net`;
      return { remoteJid: jid, fromMe: false, id: String(r.wa_message_id) };
    });
    const ok = await markInstanceMessagesRead(instance, keys).catch(() => false);
    return NextResponse.json({ ok: true, unreadCleared: true, marked: ok, count: keys.length, via: "evolution" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "mark-read failed";
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}
