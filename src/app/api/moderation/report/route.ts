import { NextRequest, NextResponse } from "next/server";
import { moderationSalesReport } from "@/lib/odoo";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/moderation/report?period=today|month|all
 * Accurate moderation sales report from confirmed Sale Orders on the Moderation
 * team — totals + per moderator (Odoo salesperson) + per product + per brand,
 * honouring the period filter.
 *
 * Company-wide sales/commission figures — management only. Before this any
 * signed-in agent could read every moderator's sales.
 */
export async function GET(request: NextRequest) {
  if (!canManageCallCenter(readSession(request))) {
    return NextResponse.json(
      { ok: false, error: "forbidden", message: "التقرير ده للإدارة بس." },
      { status: 403 },
    );
  }
  try {
    const period = (request.nextUrl.searchParams.get("period") as "today" | "month" | "all") || "all";
    const report = await moderationSalesReport(period);
    return NextResponse.json({ ok: true, period, ...report });
  } catch (error) {
    const message = error instanceof Error ? error.message : "report failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
