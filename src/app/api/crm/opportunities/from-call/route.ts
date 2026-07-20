import { NextRequest, NextResponse } from "next/server";
import { createCrmDbRecord, resolveSuiteCrmAssignedUserId } from "@/lib/suitecrm-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Record a call-center sale as a SuiteCRM opportunity (sales_stage = Closed Won),
 * assigned to the agent who closed it. This is how call-center revenue enters the CRM.
 */
export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const body = (await request.json()) as {
      amount?: number | string;
      currency?: string;
      customerName?: string;
      phone?: string;
      agentUsername?: string | null;
      suiteCrmUserId?: string | null;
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

    const agentUsername = String(
      body.agentUsername || request.headers.get("x-ops-username") || "m_5000",
    );
    let assignedUserId = resolveSuiteCrmAssignedUserId(
      agentUsername,
      body.suiteCrmUserId || request.headers.get("x-suitecrm-user-id"),
    );
    // Any agent (incl. newly added ones) — resolve SuiteCRM id from the DB when
    // the static registry doesn't map them.
    if (!assignedUserId) {
      const { data: agent } = await getAgentByUsername(agentUsername.trim().toLowerCase());
      if (agent?.suitecrm_user_id) assignedUserId = agent.suitecrm_user_id;
    }
    if (!assignedUserId) {
      return NextResponse.json(
        {
          ok: false,
          message: "لا يوجد أجنت مرتبط بـ SuiteCRM لتسجيل البيع عليه.",
          durationMs: Date.now() - startedAt,
        },
        { status: 403 },
      );
    }

    const phone = String(body.phone || "").trim();
    const customerName = String(body.customerName || "").trim();
    const currency = String(body.currency || "").trim().toUpperCase() || "EGP";
    const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    const isModeration = String(body.source || "").toLowerCase() === "moderation";
    const productName = String(body.productName || "").trim();
    // lead_source tags where the sale came from so Moderation revenue is reportable
    // separately from the call center while still counting as product revenue.
    const leadSource = isModeration ? "Moderation" : "Call Center";
    const teamLabel = isModeration ? "Moderation sale" : "Call Center sale";
    const name = [productName, customerName || phone || teamLabel].filter(Boolean).join(" — ");

    const descriptionParts = [
      `${teamLabel} (${currency})`,
      productName ? `Product: ${productName}` : "",
      body.productId ? `SKU: ${body.productId}` : "",
      phone ? `Phone: ${phone}` : "",
      String(body.notes || "").trim(),
    ].filter(Boolean);

    const record = await createCrmDbRecord(
      "opportunities",
      {
        name,
        amount,
        sales_stage: "Closed Won",
        lead_source: leadSource,
        opportunity_type: "New Business",
        date_closed: today,
        description: descriptionParts.join(" — "),
      },
      { assignedUserId },
    );

    return NextResponse.json({
      ok: true,
      record,
      amount,
      currency,
      assignedUserId,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown sale-record error";
    console.error("[API /api/crm/opportunities/from-call POST]", message);

    return NextResponse.json(
      { ok: false, message, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}
