import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import {
  salesAdmin,
  saleMonth,
  normalizeMonth,
  computeCommission,
  canManageBirdieSales,
  type CommissionTier,
} from "@/lib/sales-targets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The Birdie sales agent's own counter: target / confirmed / pending / commission
 * for a month. Identity is the signed session — an agent only ever sees their own
 * numbers; a manager may pass ?agent=<username> to read a specific agent's.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, message: "unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const month = normalizeMonth(url.searchParams.get("month") || saleMonth());
  const requested = (url.searchParams.get("agent") || "").trim().toLowerCase();
  const agent =
    requested && requested !== String(session.u).toLowerCase() && canManageBirdieSales(session)
      ? requested
      : String(session.u).toLowerCase();

  const supabase = salesAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "server_not_configured" }, { status: 503 });
  }

  const [salesRes, targetRes, tiersRes, agentRes] = await Promise.all([
    supabase.from("agent_sales").select("status").eq("agent_username", agent).eq("sale_month", month),
    supabase
      .from("agent_sales_targets")
      .select("target")
      .eq("agent_username", agent)
      .eq("sale_month", month)
      .maybeSingle(),
    supabase.from("sales_commission_tiers").select("*").eq("brand", "birdie"),
    supabase.from("call_center_agents").select("display_name").eq("username", agent).maybeSingle(),
  ]);

  const rows = (salesRes.data || []) as { status: string }[];
  const confirmed = rows.filter((r) => r.status === "confirmed").length;
  const pending = rows.filter((r) => r.status === "pending").length;
  const target = Number((targetRes.data as { target?: number } | null)?.target ?? 0);
  const tiers = (tiersRes.data || []) as CommissionTier[];
  const displayName =
    (agentRes.data as { display_name?: string } | null)?.display_name || agent;

  return NextResponse.json({
    ok: true,
    agentUsername: agent,
    displayName,
    month,
    target,
    confirmed,
    pending,
    commission: computeCommission(confirmed, tiers),
    currency: "SAR",
  });
}
