import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Current-month live totals for the subscriptions dashboard. Reads
// adobe_invoices + vodafone_monthly_billing server-side (service role) so the
// browser no longer queries those tables with the public anon key.
function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  // Company revenue totals: only whoever may open the subscriptions dashboard.
  if (!(await sessionCanAccessPage(session, "/dashboard/subscriptions"))) {
    return NextResponse.json({ ok: false, error: "forbidden", message: "اللوحة دي للإدارة بس." }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const now = new Date();
  const year = now.getFullYear();
  const month0 = now.getMonth();
  const startOfMonth = new Date(year, month0, 1).toISOString();
  const startOfNextMonth = new Date(year, month0 + 1, 1).toISOString();

  let adobeTotalUsd = 0;
  let vodafoneTotalEgp = 0;

  const { data: adobeInvoices } = await supabase
    .from("adobe_invoices")
    .select("amount_usd, paid_at")
    .gte("paid_at", startOfMonth)
    .lt("paid_at", startOfNextMonth);
  adobeTotalUsd = (adobeInvoices || []).reduce(
    (sum, invoice: { amount_usd?: number | null }) => sum + Number(invoice.amount_usd || 0),
    0,
  );

  const { data: vodafoneRows } = await supabase
    .from("vodafone_monthly_billing")
    .select("package_price, extra_recharges, extra_recharge_cost")
    .eq("billing_year", year)
    .eq("billing_month", month0 + 1);
  vodafoneTotalEgp = (vodafoneRows || []).reduce(
    (
      sum,
      row: { package_price?: number | null; extra_recharges?: number | null; extra_recharge_cost?: number | null },
    ) => {
      const packagePrice = Number(row.package_price || 0);
      const extraCount = Number(row.extra_recharges || 0);
      const extraCost = Number(row.extra_recharge_cost || 0);
      return sum + packagePrice + extraCount * extraCost;
    },
    0,
  );

  return NextResponse.json({ ok: true, adobeTotalUsd, vodafoneTotalEgp });
}
