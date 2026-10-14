import { NextRequest, NextResponse } from "next/server";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { createOdooWonOpportunity, createModerationSale, createCallCenterSale, isOdooConfigured, teamForBrand } from "@/lib/odoo";
import { markCustomerSale } from "@/lib/customer-owners-db";
import { readSession, canManageCallCenter, isReadOnlyMonitor } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Record a call-center / moderation sale as a WON Odoo opportunity (was a
 * SuiteCRM Closed-Won opportunity). The revenue lands in Odoo on the agent's
 * sales team, tagged Call Center or Moderation so each is reportable.
 */
export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  // Who is recording this sale is decided here, not by the caller. The agent name
  // used to be read straight from the request body (with an x-ops-username header
  // as a fallback), so anyone with a session could book revenue against a
  // colleague's name — and the mobile app now reaches this endpoint from a phone.
  // A manager may still record on someone's behalf; an agent may only record their
  // own, and the read-only campaign monitor may record nothing at all.
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, message: "unauthorized" }, { status: 401 });
  }
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json({ ok: false, message: "read_only" }, { status: 403 });
  }

  try {
    const body = (await request.json()) as {
      amount?: number | string;
      currency?: string;
      customerName?: string;
      phone?: string;
      agentUsername?: string | null;
      notes?: string | null;
      source?: string | null;
      productId?: string | null;
      productName?: string | null;
    };

    const amount = Number(String(body.amount ?? "").replace(/[^\d.]/g, ""));
    if (!amount || amount <= 0) {
      return NextResponse.json(
        { ok: false, message: "مبلغ البيع غير صحيح.", durationMs: Date.now() - startedAt },
        { status: 400 },
      );
    }
    if (!isOdooConfigured()) {
      return NextResponse.json(
        { ok: false, message: "Odoo CRM is not configured on the server.", durationMs: Date.now() - startedAt },
        { status: 502 },
      );
    }

    // Flag this customer as a closed sale for the campaign dashboard (hot/sale/cold).
    const salePhone = String(body.phone || "").trim();
    if (salePhone) void markCustomerSale(salePhone);

    const me = String(session.u).toLowerCase();
    const requested = String(body.agentUsername || "").trim().toLowerCase();
    const agentUsername =
      requested && requested !== me && canManageCallCenter(session) ? requested : me;
    const currency = String(body.currency || "").trim().toUpperCase() || "SAR";
    const isModeration = String(body.source || "").toLowerCase() === "moderation";
    const productName = String(body.productName || "").trim();

    // ── Moderation: record it the Odoo-native way — a confirmed Sale Order on the
    //    Moderation team + salesperson, real product, draft invoice ready. This is
    //    what makes the pipeline and per-moderator reporting accurate. ──
    if (isModeration) {
      const { data: agent } = await getAgentByUsername(agentUsername);
      const sale = await createModerationSale({
        phone: String(body.phone || "").trim() || null,
        customerName: String(body.customerName || "").trim() || null,
        moderatorEmail: agent?.email ?? null,
        productCatalogId: body.productId || null,
        productName: productName || null,
        amount,
        notes: String(body.notes || "").trim() || null,
      });
      if (!sale) {
        return NextResponse.json({ ok: false, message: "تعذّر تسجيل البيع في أودو.", durationMs: Date.now() - startedAt }, { status: 502 });
      }
      return NextResponse.json({ ok: true, record: { id: sale.saleOrderId }, saleOrder: sale.name, invoice: sale.invoice, amount, currency, durationMs: Date.now() - startedAt });
    }

    // ── Call center ──
    const { data: agent } = await getAgentByUsername(agentUsername);

    // If the agent picked a PRODUCT, record a real product sale.order on the
    // product's team (Birdie=1 / Melsya=6) so the manager's product-line cards
    // light up. Otherwise fall back to a text-only won opportunity.
    if (body.productId || productName) {
      const sale = await createCallCenterSale({
        phone: String(body.phone || "").trim() || null,
        customerName: String(body.customerName || "").trim() || null,
        agentEmail: agent?.email ?? null,
        agentName: agent?.display_name ?? null,
        productCatalogId: body.productId || null,
        productName: productName || null,
        amount,
        notes: String(body.notes || "").trim() || null,
      });
      if (sale) {
        return NextResponse.json({ ok: true, record: { id: sale.saleOrderId }, saleOrder: sale.name, invoice: sale.invoice, amount, currency, durationMs: Date.now() - startedAt });
      }
    }

    const teamId = teamForBrand(agent?.brand ?? null) ?? teamForBrand(currency === "EGP" ? "sanad" : "birdie");
    const notes = [
      `Call Center sale (${currency})`,
      body.productId ? `SKU: ${body.productId}` : "",
      String(body.notes || "").trim(),
    ]
      .filter(Boolean)
      .join(" — ");

    const id = await createOdooWonOpportunity({
      amount,
      customerName: String(body.customerName || "").trim() || null,
      phone: String(body.phone || "").trim() || null,
      teamId,
      productName: productName || null,
      notes,
      tag: "Call Center",
    });

    return NextResponse.json({
      ok: true,
      record: { id },
      amount,
      currency,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sale-record error";
    console.error("[API /api/crm/opportunities/from-call POST]", message);
    return NextResponse.json({ ok: false, message, durationMs: Date.now() - startedAt }, { status: 502 });
  }
}
