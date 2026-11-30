import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { supportDb } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The manager's review list (owner, 28 Nov): every maintenance ticket number and every
 * renewal receipt / invoice number an agent typed — recorded as typed, not looked up in
 * any Odoo — so the manager can check them against the other system and tick them off.
 *
 * GET  ?days=60&all=1      the numbers (unreviewed only unless all=1)
 * POST { id, reviewed }    tick / untick one
 */
export async function GET(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  try {
    const p = request.nextUrl.searchParams;
    const days = Math.min(365, Math.max(1, Number(p.get("days") || 60)));
    const since = new Date(Date.now() - days * 86400000).toISOString();
    let q = supportDb()!
      .from("support_case_events")
      .select("id, case_id, renewal_id, customer_phone, at, kind, to_status, actor_username, actor_name, ref, reason, reviewed_at, reviewed_by_name")
      .not("ref", "is", null)
      .in("kind", ["status", "escalation_closed", "renewal_paid"])
      .gte("at", since)
      .order("at", { ascending: false })
      .limit(1000);
    if (p.get("all") !== "1") q = q.is("reviewed_at", null);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const rows = (data || []).filter((e) => e.kind === "renewal_paid" || e.to_status === "maintenance");

    // Customer names + what the number belongs to.
    const caseIds = [...new Set(rows.map((r) => r.case_id).filter(Boolean))] as number[];
    const renIds = [...new Set(rows.map((r) => r.renewal_id).filter(Boolean))] as number[];
    const names = new Map<string, string>();
    const renInfo = new Map<number, { device: string | null; product: string | null; plan: string | null; amount: number | null; customer_name: string | null }>();
    for (let i = 0; i < caseIds.length; i += 150) {
      const { data: cs } = await supportDb()!.from("support_cases").select("id, customer_phone, customer_name").in("id", caseIds.slice(i, i + 150));
      for (const c of cs || []) if (c.customer_name) names.set(c.customer_phone as string, c.customer_name as string);
    }
    for (let i = 0; i < renIds.length; i += 150) {
      const { data: rs } = await supportDb()!.from("support_renewals").select("id, customer_name, device, product, plan, amount").in("id", renIds.slice(i, i + 150));
      for (const r of rs || []) renInfo.set(r.id as number, { device: r.device as string, product: r.product as string, plan: r.plan as string, amount: r.amount as number, customer_name: r.customer_name as string });
    }
    const { count } = await supportDb()!
      .from("support_case_events")
      .select("id", { count: "exact", head: true })
      .not("ref", "is", null)
      .in("kind", ["status", "escalation_closed", "renewal_paid"])
      .gte("at", since)
      .is("reviewed_at", null);

    return NextResponse.json({
      ok: true,
      pending: count ?? 0,
      rows: rows.map((r) => {
        const ren = r.renewal_id ? renInfo.get(r.renewal_id as number) : undefined;
        return {
          id: r.id,
          type: r.kind === "renewal_paid" ? "invoice" : "maintenance",
          ref: r.ref,
          at: r.at,
          phone: r.customer_phone,
          customer: ren?.customer_name || names.get(r.customer_phone as string) || null,
          by: r.actor_name || r.actor_username,
          case_id: r.case_id,
          device: ren?.device || null,
          product: ren?.product || null,
          plan: ren?.plan || null,
          amount: ren?.amount ?? null,
          reviewed_at: r.reviewed_at,
          reviewed_by: r.reviewed_by_name,
        };
      }),
    });
  } catch (err) {
    return supportFail(err);
  }
}

export async function POST(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  try {
    const b = (await request.json().catch(() => ({}))) as { id?: number; reviewed?: boolean };
    const id = Number(b.id);
    if (!id) return NextResponse.json({ ok: false, error: "رقم غير معروف", error_en: "Unknown item" }, { status: 400 });
    const patch = b.reviewed === false
      ? { reviewed_at: null, reviewed_by: null, reviewed_by_name: null }
      : { reviewed_at: new Date().toISOString(), reviewed_by: g.actor.username, reviewed_by_name: g.actor.name };
    const { error } = await supportDb()!.from("support_case_events").update(patch).eq("id", id).not("ref", "is", null);
    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return supportFail(err);
  }
}
