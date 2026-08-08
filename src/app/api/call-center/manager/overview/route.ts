import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { getCallCenterOverview, type CallScope } from "@/lib/call-center-manager-db";
import { listAgents } from "@/lib/call-center-agents-db";
import { callCenterSalesReport, sanadDonationReport } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Period = "today" | "month" | "all";

/** [from, to) UTC window for the given period (to is exclusive = start of next day). */
function windowForPeriod(period: Period): { from: string; to: string } {
  const now = new Date();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startOfTomorrow = startOfToday + 24 * 60 * 60 * 1000;
  if (period === "today") {
    return { from: new Date(startOfToday).toISOString(), to: new Date(startOfTomorrow).toISOString() };
  }
  if (period === "month") {
    const startOfMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    return { from: new Date(startOfMonth).toISOString(), to: new Date(startOfTomorrow).toISOString() };
  }
  // all-time: wide-open lower bound
  return { from: "2000-01-01T00:00:00.000Z", to: new Date(startOfTomorrow).toISOString() };
}

/**
 * GET /api/call-center/manager/overview?scope=all|egypt|ksa&period=today|month|all
 *   [&from=ISO&to=ISO]
 *
 * The Call Center Manager rollup: call metrics (both regions), Odoo sales by
 * product line + agent, and the agent roster. Manager/admin only.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const q = request.nextUrl.searchParams;
  const scopeParam = String(q.get("scope") || "all").toLowerCase();
  const scope: CallScope = scopeParam === "egypt" || scopeParam === "ksa" ? scopeParam : "all";
  const periodParam = String(q.get("period") || "today").toLowerCase();
  const period: Period = periodParam === "month" || periodParam === "all" ? periodParam : "today";

  // Explicit from/to override the period shortcut (used by the reports/export view).
  const fromParam = q.get("from");
  const toParam = q.get("to");
  const win = fromParam && toParam ? { from: fromParam, to: toParam } : windowForPeriod(period);

  const salesPeriod: Period = period; // sales honour the same shortcut

  // The region/line split is decided by each agent's BRAND, not by which call
  // table the row sits in (Saudi agents' calls have been landing in the Egypt
  // table). Egypt = Sanad (charity, EGP); KSA/UAE = the product lines (SAR).
  const EGYPT_BRANDS = new Set(["sanad"]);
  const KSA_BRANDS = new Set(["birdie", "melsya", "uae"]);
  const { data: allAgents } = await listAgents(); // every agent, for brand classification
  const agents = allAgents || [];
  const allowedUsernames: Set<string> | undefined =
    scope === "egypt"
      ? new Set(agents.filter((a) => EGYPT_BRANDS.has(String(a.brand || ""))).map((a) => String(a.username)))
      : scope === "ksa"
        ? new Set(agents.filter((a) => KSA_BRANDS.has(String(a.brand || ""))).map((a) => String(a.username)))
        : undefined;

  const [callsRes, salesRes, donationsRes] = await Promise.all([
    getCallCenterOverview({ from: win.from, to: win.to, allowedUsernames }),
    // Sanad (Egypt) is donations, not product sales — no product sale.orders exist
    // for it, so skip the SAR product report entirely for the Egypt scope.
    scope === "egypt" ? Promise.resolve(null) : callCenterSalesReport(salesPeriod).catch(() => null),
    // For the Egypt (Sanad) scope, surface the charity donation report instead.
    scope === "egypt" ? sanadDonationReport({ from: win.from.slice(0, 10), to: win.to.slice(0, 10) }).catch(() => null) : Promise.resolve(null),
  ]);

  if (callsRes.error) {
    return NextResponse.json({ ok: false, error: callsRes.error.message }, { status: 500 });
  }

  // The real-CDR overview only knows usernames — resolve display names + brands
  // from the roster for the leaderboard.
  const nameByUser = new Map<string, string>();
  for (const a of agents) nameByUser.set(String(a.username), String(a.display_name || a.username));
  if (callsRes.data?.byAgent) {
    for (const row of callsRes.data.byAgent) {
      row.name = String(nameByUser.get(String(row.username)) ?? row.name);
    }
  }
  if (callsRes.data?.recent) {
    for (const row of callsRes.data.recent) {
      row.agent_name = String(nameByUser.get(String(row.agent_username)) ?? row.agent_name);
    }
  }

  const roster = agents.map((a) => ({
    username: a.username,
    name: a.display_name,
    email: a.email,
    brand: a.brand,
    region: a.region,
    team: a.team,
    role: a.role,
    status: a.status,
    sip_extension: a.sip_extension,
  }));

  return NextResponse.json({
    ok: true,
    window: { ...win, scope, period },
    calls: callsRes.data,
    sales: salesRes, // null if Odoo unreachable — the UI degrades gracefully
    donations: donationsRes, // Egypt/Sanad only: donation totals + breakdown + receipts
    roster,
  });
}
