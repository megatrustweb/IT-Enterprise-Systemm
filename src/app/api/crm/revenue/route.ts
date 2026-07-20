import { NextRequest, NextResponse } from "next/server";
import { fetchCallCenterRevenue } from "@/lib/suitecrm-db";
import { CALL_CENTER_AGENT_PROFILES } from "@/lib/call-center-agents";
import { getCallCenterBrandFromUsername } from "@/lib/call-center-workspaces";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// brand → currency (Sanad EGY = EGP, Birdie KSA = SAR).
function currencyForBrand(brand: string | null): "EGP" | "SAR" {
  return brand === "birdie" ? "SAR" : "EGP";
}

// Reverse map: SuiteCRM user id → agent profile.
const PROFILE_BY_SUITECRM_ID = Object.values(CALL_CENTER_AGENT_PROFILES).reduce<
  Record<string, (typeof CALL_CENTER_AGENT_PROFILES)[string]>
>((acc, profile) => {
  if (profile.suiteCrmUserId) acc[profile.suiteCrmUserId] = profile;
  return acc;
}, {});

export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  const periodParam = request.nextUrl.searchParams.get("period");
  const period = periodParam === "today" || periodParam === "all" ? periodParam : "month";

  try {
    const rows = await fetchCallCenterRevenue(period);

    const agents: Array<{
      username: string;
      displayName: string;
      brand: string | null;
      currency: "EGP" | "SAR";
      total: number;
      deals: number;
    }> = [];
    const unmapped: Array<{ assignedUserId: string; total: number; deals: number }> = [];
    const totals: Record<string, number> = { EGP: 0, SAR: 0 };

    for (const row of rows) {
      const profile = PROFILE_BY_SUITECRM_ID[row.assignedUserId];
      if (!profile) {
        unmapped.push(row);
        continue;
      }
      const brand = getCallCenterBrandFromUsername(profile.username);
      const currency = currencyForBrand(brand);
      totals[currency] += row.total;
      agents.push({
        username: profile.username,
        displayName: profile.displayName,
        brand,
        currency,
        total: row.total,
        deals: row.deals,
      });
    }

    agents.sort((a, b) => b.total - a.total);

    return NextResponse.json({
      ok: true,
      period,
      agents,
      totals,
      unmapped,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown revenue error";
    console.error("[API /api/crm/revenue GET]", message);
    return NextResponse.json(
      { ok: false, message, agents: [], totals: { EGP: 0, SAR: 0 }, durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}
