import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, isReadOnlyMonitor } from "@/lib/session";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { setOdooCustomerName, getOdooCustomerName } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * GET /api/whatsapp/customer-name?phone=  → the best known name for a number:
 * the one saved locally (WhatsApp), else the one from Odoo. Used to pull an
 * Odoo-entered name back into the WhatsApp chat.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const raw = req.nextUrl.searchParams.get("phone") || "";
  const phone = normalizeWhatsAppPhone(raw) || raw.replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  const supabase = admin();
  let localName: string | null = null;
  if (supabase) {
    const { data } = await supabase
      .from("customer_owners")
      .select("customer_name")
      .eq("customer_phone", phone)
      .maybeSingle();
    localName = (data as { customer_name?: string } | null)?.customer_name || null;
  }
  if (localName) return NextResponse.json({ ok: true, name: localName, source: "local" });

  const odooName = await getOdooCustomerName(phone).catch(() => null);
  return NextResponse.json({ ok: true, name: odooName, source: odooName ? "odoo" : "none" });
}

/**
 * POST /api/whatsapp/customer-name  { phone, name }
 * Save the customer's name so it shows the SAME in the WhatsApp chat AND in Odoo:
 * writes the WhatsApp conversation + owner row, and renames their Odoo partner +
 * leads. Any signed-in agent (support / sales / Sanad) may name their customer.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (isReadOnlyMonitor(session)) return NextResponse.json({ ok: false, error: "read_only" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { phone?: string; name?: string } | null;
  const phone = normalizeWhatsAppPhone(String(body?.phone || "")) || String(body?.phone || "").replace(/\D/g, "");
  const name = String(body?.name || "").trim();
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });
  if (!name) return NextResponse.json({ ok: false, error: "name required" }, { status: 400 });

  const supabase = admin();
  if (supabase) {
    // Show it in the WhatsApp inbox (conversation + owner row, whichever exists).
    await supabase.from("whatsapp_conversations").update({ customer_name: name }).eq("customer_phone", phone);
    await supabase.from("customer_owners").update({ customer_name: name }).eq("customer_phone", phone);
  }

  // Mirror to Odoo (partner + leads) so the CRM shows the same name. Best-effort.
  void setOdooCustomerName(phone, name);

  return NextResponse.json({ ok: true, phone, name });
}
