import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { normalizeWhatsAppPhone, isWhatsAppLidPhone } from "@/lib/whatsappPhoneUtils";
import { markInstanceMessagesRead, resolveSendInstance } from "@/lib/whatsapp-evolution";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/mark-read  { phone, brand? }
 * Sends a WhatsApp read receipt for the customer's recent inbound messages so the
 * customer sees the blue ✓✓ once the agent opens the conversation. Best-effort.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const phone = String(body?.phone || "").trim();
    const brand = body?.brand ? normalizeCallCenterBrand(body.brand) : null;
    if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

    const instance = await resolveSendInstance(brand, phone);
    if (!instance) return NextResponse.json({ ok: true, skipped: "no-connected-instance" });

    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json({ ok: true, skipped: "no-supabase" });
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const normalized = normalizeWhatsAppPhone(phone);
    const digits = normalized.replace(/\D/g, "");

    const { data } = await supabase
      .from("whatsapp_messages")
      .select("wa_message_id, customer_phone")
      .eq("direction", "inbound")
      .in("customer_phone", [normalized, digits])
      .not("wa_message_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(30);

    const keys = (data || [])
      .filter((r) => r.wa_message_id)
      .map((r) => {
        const p = String(r.customer_phone || "").replace(/\D/g, "");
        const jid = isWhatsAppLidPhone(String(r.customer_phone || "")) ? `${p}@lid` : `${p}@s.whatsapp.net`;
        return { remoteJid: jid, fromMe: false, id: String(r.wa_message_id) };
      });

    const ok = await markInstanceMessagesRead(instance, keys).catch(() => false);
    return NextResponse.json({ ok: true, marked: ok, count: keys.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "mark-read failed";
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}
