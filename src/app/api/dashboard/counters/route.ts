import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Dashboard movement gauges — read ENTIRELY server-side so the home dashboard no
// longer hits Supabase with the public anon key for any of them. The cluster tables
// (departments, assets, temporary_custodies, it_tickets, employees) are joined here
// with the "soft" counters (subscriptions, invoices, budget, monitoring,
// integrations) that the page used to count from the browser. Each soft counter
// tries a few candidate table names and degrades to 0 when none exist / are
// readable — identical to the old client helper, minus the anon access.
function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function GET(req: NextRequest) {
  if (!readSession(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  // First candidate table that exists AND is readable wins; 0 if none do.
  const softCount = async (names: string[]): Promise<number> => {
    for (const name of names) {
      const { count, error } = await supabase.from(name).select("*", { count: "exact", head: true });
      if (!error) return count ?? 0;
    }
    return 0;
  };

  const [
    departmentsResult,
    custodiesResult,
    assetsResult,
    ticketsResult,
    employeesResult,
    subscriptions,
    invoices,
    budget,
    monitoring,
    integrations,
  ] = await Promise.all([
    supabase.from("departments").select("id", { count: "exact", head: true }),
    supabase.from("temporary_custodies").select("id", { count: "exact", head: true }),
    supabase.from("assets").select("id, status, employee_id"),
    supabase.from("it_tickets").select("id", { count: "exact", head: true }),
    // employees is anon-revoked now, so its count has to come from here too.
    supabase.from("employees").select("id", { count: "exact", head: true }),
    softCount(["subscriptions", "company_subscriptions"]),
    softCount(["invoices", "billing_invoices", "subscription_invoices"]),
    softCount(["budget", "budgets", "finance_budget"]),
    softCount(["monitoring_events", "monitoring_nodes", "systems"]),
    softCount(["taskedin_integrations", "api_integrations", "sync_targets"]),
  ]);

  return NextResponse.json({
    ok: true,
    departments: departmentsResult.error ? 0 : departmentsResult.count ?? 0,
    temporaryCustodies: custodiesResult.error ? 0 : custodiesResult.count ?? 0,
    assets: assetsResult.error ? [] : assetsResult.data ?? [],
    itTickets: ticketsResult.error ? 0 : ticketsResult.count ?? 0,
    employees: employeesResult.error ? 0 : employeesResult.count ?? 0,
    subscriptions,
    invoices,
    budget,
    monitoring,
    integrations,
  });
}
