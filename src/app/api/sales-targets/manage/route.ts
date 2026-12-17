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
 * Management console for the Birdie sales target tracker (Hoda / Dr. Nessren).
 * GET  — every Birdie sales agent's target/confirmed/pending/commission for a
 *        month, team totals, the commission tiers, and the list of pending sales
 *        awaiting an installation confirmation.
 * POST — set_target | confirm_sale | cancel_sale | update_tiers.
 * Both require a manager session (identity from the signed session only).
 */

type AgentRow = { username: string; display_name: string | null; role: string | null; team: string | null };

export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageBirdieSales(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }
  const supabase = salesAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "server_not_configured" }, { status: 503 });
  }

  const month = normalizeMonth(new URL(request.url).searchParams.get("month") || saleMonth());

  const [agentsRes, targetsRes, salesRes, tiersRes] = await Promise.all([
    supabase.from("call_center_agents").select("username, display_name, role, team").eq("brand", "birdie"),
    supabase.from("agent_sales_targets").select("agent_username, target").eq("sale_month", month),
    supabase
      .from("agent_sales")
      .select("id, agent_username, status, customer_name, customer_phone, product_name, amount, currency, created_at")
      .eq("brand", "birdie")
      .eq("sale_month", month),
    supabase.from("sales_commission_tiers").select("*").eq("brand", "birdie").order("sort", { ascending: true }),
  ]);

  const tiers = (tiersRes.data || []) as CommissionTier[];
  const targetMap = new Map<string, number>();
  for (const r of (targetsRes.data || []) as { agent_username: string; target: number }[]) {
    targetMap.set(r.agent_username, Number(r.target) || 0);
  }

  type SaleRow = {
    id: number; agent_username: string; status: string; customer_name: string | null;
    customer_phone: string | null; product_name: string | null; amount: number | null;
    currency: string | null; created_at: string;
  };
  const sales = (salesRes.data || []) as SaleRow[];
  const confirmedBy = new Map<string, number>();
  const pendingBy = new Map<string, number>();
  for (const s of sales) {
    if (s.status === "confirmed") confirmedBy.set(s.agent_username, (confirmedBy.get(s.agent_username) || 0) + 1);
    else if (s.status === "pending") pendingBy.set(s.agent_username, (pendingBy.get(s.agent_username) || 0) + 1);
  }

  // Sales agents only (exclude the support team line that shares the brand).
  const agents = ((agentsRes.data || []) as AgentRow[]).filter(
    (a) => String(a.team || "").toLowerCase() !== "birdie_support",
  );

  const rows = agents
    .map((a) => {
      const confirmed = confirmedBy.get(a.username) || 0;
      const pending = pendingBy.get(a.username) || 0;
      return {
        agentUsername: a.username,
        displayName: a.display_name || a.username,
        target: targetMap.get(a.username) || 0,
        confirmed,
        pending,
        commission: computeCommission(confirmed, tiers),
      };
    })
    .sort((x, y) => y.confirmed - x.confirmed || x.displayName.localeCompare(y.displayName, "ar"));

  const totals = rows.reduce(
    (acc, r) => {
      acc.target += r.target;
      acc.confirmed += r.confirmed;
      acc.pending += r.pending;
      acc.commission += r.commission;
      return acc;
    },
    { target: 0, confirmed: 0, pending: 0, commission: 0 },
  );

  const pendingSales = sales
    .filter((s) => s.status === "pending")
    .map((s) => ({
      id: s.id,
      agentUsername: s.agent_username,
      customerName: s.customer_name,
      customerPhone: s.customer_phone,
      productName: s.product_name,
      amount: s.amount,
      currency: s.currency || "SAR",
      createdAt: s.created_at,
    }));

  return NextResponse.json({ ok: true, month, currency: "SAR", rows, totals, tiers, pendingSales });
}

export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canManageBirdieSales(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }
  const supabase = salesAdmin();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "server_not_configured" }, { status: 503 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "bad_request" }, { status: 400 });
  }
  const action = String(body.action || "");
  const me = String(session!.u).toLowerCase();

  if (action === "set_target") {
    const agent = String(body.agent || "").trim().toLowerCase();
    const month = normalizeMonth(body.month || saleMonth());
    const target = Math.max(0, Math.round(Number(body.target)));
    if (!agent || !Number.isFinite(target)) {
      return NextResponse.json({ ok: false, message: "bad_request" }, { status: 400 });
    }
    const { error } = await supabase
      .from("agent_sales_targets")
      .upsert(
        { agent_username: agent, sale_month: month, target, set_by: me, updated_at: new Date().toISOString() },
        { onConflict: "agent_username,sale_month" },
      );
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "confirm_sale" || action === "cancel_sale") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) return NextResponse.json({ ok: false, message: "bad_request" }, { status: 400 });
    const patch =
      action === "confirm_sale"
        ? { status: "confirmed", confirmed_at: new Date().toISOString(), confirmed_by: me }
        : { status: "cancelled", confirmed_at: new Date().toISOString(), confirmed_by: me };
    const { error } = await supabase.from("agent_sales").update(patch).eq("id", id).eq("status", "pending");
    if (error) return NextResponse.json({ ok: false, message: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "update_tiers") {
    const input = Array.isArray(body.tiers) ? (body.tiers as Record<string, unknown>[]) : [];
    const clean = input
      .map((t, i) => ({
        brand: "birdie",
        min_sales: Math.max(1, Math.round(Number(t.min_sales))),
        max_sales: t.max_sales == null || t.max_sales === "" ? null : Math.round(Number(t.max_sales)),
        rate_per_sale: Math.max(0, Number(t.rate_per_sale)),
        active: t.active === false ? false : true,
        sort: i + 1,
        updated_at: new Date().toISOString(),
      }))
      .filter((t) => Number.isFinite(t.min_sales) && Number.isFinite(t.rate_per_sale));
    if (!clean.length) return NextResponse.json({ ok: false, message: "no_tiers" }, { status: 400 });
    // Replace the Birdie tier set atomically enough for a single editor.
    const del = await supabase.from("sales_commission_tiers").delete().eq("brand", "birdie");
    if (del.error) return NextResponse.json({ ok: false, message: del.error.message }, { status: 500 });
    const ins = await supabase.from("sales_commission_tiers").insert(clean);
    if (ins.error) return NextResponse.json({ ok: false, message: ins.error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, message: "unknown_action" }, { status: 400 });
}
