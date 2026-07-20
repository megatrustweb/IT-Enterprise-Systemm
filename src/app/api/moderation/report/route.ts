import { NextRequest, NextResponse } from "next/server";
import { fetchModerationSales, listSuiteCrmUsers } from "@/lib/suitecrm-db";
import { listAgents } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/moderation/report?period=today|month|all
 * Moderation sales report: totals + breakdown per moderator and per product.
 */
export async function GET(request: NextRequest) {
  try {
    const period = (request.nextUrl.searchParams.get("period") as "today" | "month" | "all") || "all";

    const [sales, agentsRes, crmUsers] = await Promise.all([
      fetchModerationSales(period).catch(() => []),
      listAgents({ team: "moderation" }),
      listSuiteCrmUsers().catch(() => []),
    ]);

    // Map SuiteCRM assigned-user id -> a readable moderator name.
    const nameById = new Map<string, string>();
    for (const u of crmUsers) nameById.set(u.id, u.full_name || u.user_name || u.id);
    for (const a of agentsRes.data || []) {
      if (a.suitecrm_user_id) nameById.set(a.suitecrm_user_id, a.display_name);
    }
    const label = (id: string) => nameById.get(id) || (id ? `#${id.slice(0, 8)}` : "غير معيّن");

    let totalAmount = 0;
    let totalDeals = 0;
    const byModerator = new Map<string, { name: string; amount: number; deals: number }>();
    const byProduct = new Map<string, { product: string; amount: number; deals: number }>();

    for (const row of sales) {
      totalAmount += row.amount;
      totalDeals += row.deals;

      const mKey = row.assignedUserId || "unassigned";
      const m = byModerator.get(mKey) || { name: label(row.assignedUserId), amount: 0, deals: 0 };
      m.amount += row.amount;
      m.deals += row.deals;
      byModerator.set(mKey, m);

      const p = byProduct.get(row.product) || { product: row.product, amount: 0, deals: 0 };
      p.amount += row.amount;
      p.deals += row.deals;
      byProduct.set(row.product, p);
    }

    return NextResponse.json({
      ok: true,
      period,
      totals: { amount: totalAmount, deals: totalDeals, currency: "SAR" },
      byModerator: [...byModerator.values()].sort((a, b) => b.amount - a.amount),
      byProduct: [...byProduct.values()].sort((a, b) => b.amount - a.amount),
      // Full detail so the manager sees each moderator's device breakdown.
      rows: sales.map((r) => ({ moderator: label(r.assignedUserId), product: r.product, amount: r.amount, deals: r.deals })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "report failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
