import { NextRequest, NextResponse } from "next/server";
import { moderationSalesReport } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/moderation/report?period=today|month|all
 * Accurate moderation sales report from confirmed Sale Orders on the Moderation
 * team — totals + per moderator (Odoo salesperson) + per product + per brand,
 * honouring the period filter.
 */
export async function GET(request: NextRequest) {
  try {
    const period = (request.nextUrl.searchParams.get("period") as "today" | "month" | "all") || "all";
    const report = await moderationSalesReport(period);
    return NextResponse.json({ ok: true, period, ...report });
  } catch (error) {
    const message = error instanceof Error ? error.message : "report failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
