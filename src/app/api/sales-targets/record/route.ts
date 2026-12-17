import { NextRequest, NextResponse } from "next/server";
import { readSession, isReadOnlyMonitor } from "@/lib/session";
import { salesAdmin, saleMonth, isBirdieSalesSession } from "@/lib/sales-targets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Log a sale the agent just recorded from the inbox into the Birdie sales ledger.
 * The sale starts as "pending" and only counts once its installation is confirmed
 * (by a manager, or later the installation team's Odoo sync).
 *
 * Called right after the existing /api/crm/opportunities/from-call succeeds, so
 * that endpoint (and the Odoo revenue it books) is untouched. The agent is the
 * signed session — never a client value — and only Birdie sales sessions write
 * here, so a Sanad/Melsya/moderation sale never lands in the Birdie tracker.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, message: "unauthorized" }, { status: 401 });
  }
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json({ ok: false, message: "read_only" }, { status: 403 });
  }
  if (!isBirdieSalesSession(session)) {
    // Not a Birdie sales agent — nothing to track, but not an error for the caller.
    return NextResponse.json({ ok: true, tracked: false });
  }

  const supabase = salesAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "server_not_configured" }, { status: 503 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const amountRaw = Number(String(body.amount ?? "").replace(/[^\d.]/g, ""));
  const row = {
    agent_username: String(session.u).toLowerCase(),
    brand: "birdie",
    sale_month: saleMonth(),
    customer_phone: body.phone ? String(body.phone) : null,
    customer_name: body.customerName ? String(body.customerName) : null,
    product_id: body.productId ? String(body.productId) : null,
    product_name: body.productName ? String(body.productName) : null,
    amount: Number.isFinite(amountRaw) && amountRaw > 0 ? amountRaw : null,
    currency: body.currency ? String(body.currency) : "SAR",
    source: body.source ? String(body.source) : "whatsapp",
    status: "pending" as const,
  };

  const { data, error } = await supabase.from("agent_sales").insert(row).select("id").maybeSingle();
  if (error) {
    return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, tracked: true, id: (data as { id?: number } | null)?.id ?? null });
}
