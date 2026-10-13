import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter, isReadOnlyMonitor } from "@/lib/session";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { LEAD_NOTE_MAX, isLeadStatus, type LeadStatus } from "@/lib/lead-status";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";



function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/whatsapp/inbox/status  { phone, status, note }
 *
 * Record what the customer actually said — interested, not interested, wants
 * technical support, or cold — with a one-line note in the agent's own words.
 *
 * This is deliberately separate from the two flags beside it: `hot_lead` is
 * urgency ("call this one first") and `has_sale` is the outcome. A lead can be
 * interested without being hot, and hot without having bought. Collapsing them
 * would lose exactly the distinction the call-center manager reads this for.
 *
 * Who may set it: the owning agent, or a manager (same rule as the hot flag).
 * The read-only campaign monitor may see it and never change it.
 *
 * Sending status: null clears both the status and the note — an agent who marked
 * the wrong conversation has to be able to undo it.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json({ ok: false, error: "read_only" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as
    | {
        phone?: string;
        status?: string | null;
        note?: string | null;
        product?: string | null;
        price?: number | string | null;
      }
    | null;

  const phone =
    normalizeWhatsAppPhone(String(body?.phone || "")) ||
    String(body?.phone || "").replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  const raw = body?.status == null ? null : String(body.status).trim();
  if (raw && !isLeadStatus(raw)) {
    return NextResponse.json({ ok: false, error: "unknown status" }, { status: 400 });
  }
  const status = (raw || null) as LeadStatus | null;
  const note = status ? String(body?.note ?? "").trim().slice(0, LEAD_NOTE_MAX) : "";

  // "purchased" carries what was bought and for how much. Kept in their own columns
  // so a month's sales can be summed, instead of being read back out of a note.
  const bought = status === "purchased";
  const product = bought ? String(body?.product ?? "").trim().slice(0, 80) : "";
  const rawPrice = bought ? Number(body?.price) : NaN;
  const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? Number(rawPrice.toFixed(2)) : null;

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const me = String(session.u).toLowerCase();
  const isManager = canManageCallCenter(session);

  // The lead row has to exist — a conversation someone owns. An agent may only
  // classify their own customers; a manager may classify any.
  const { data: row } = await supabase
    .from("customer_owners")
    .select("owner_username")
    .eq("customer_phone", phone)
    .maybeSingle();

  if (!row) return NextResponse.json({ ok: false, error: "not_owned" }, { status: 404 });
  if (
    !isManager &&
    String((row as { owner_username?: string }).owner_username || "").toLowerCase() !== me
  ) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  // Who classified it and when travels with the status. Without it the manager
  // sees a verdict with nobody behind it, which is not worth much in a review.
  const { error } = await supabase
    .from("customer_owners")
    .update({
      lead_status: status,
      lead_note: note || null,
      lead_status_at: status ? new Date().toISOString() : null,
      lead_status_by: status ? me : null,
      purchase_product: bought ? product || null : null,
      purchase_price: bought ? price : null,
      purchase_at: bought ? new Date().toISOString() : null,
      // The sale flag has existed all along and was set once in 2,733 customers,
      // which is why the dashboard reads "Sales 0%". Marking a purchase here sets
      // it, so conversion finally counts itself instead of being tallied by hand.
      has_sale: bought ? true : false,
      sale_at: bought ? new Date().toISOString() : null,
    })
    .eq("customer_phone", phone);

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  return NextResponse.json({
    ok: true,
    phone,
    status,
    note: note || null,
    by: status ? me : null,
    ...(bought ? { product: product || null, price } : {}),
  });
}
