import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { listCases, supportRoster, getSettings, supportDb, OPEN_STATUSES } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/support/cases — what the support inbox needs every few seconds: each
 * customer's current case (status, owner, where it came from), the tab counts, and the
 * team (online / on break). Everyone on the team sees every case, by the owner's decision.
 */
export async function GET(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  try {
    const [cases, roster, settings] = await Promise.all([listCases(2), supportRoster(), getSettings()]);
    const keys = [...OPEN_STATUSES, "solved"];
    const counts: Record<string, number> = Object.fromEntries(keys.map((s) => [s, 0]));
    const mine: Record<string, number> = Object.fromEntries(keys.map((s) => [s, 0]));
    for (const c of cases) {
      counts[c.status] = (counts[c.status] || 0) + 1;
      if (String(c.owner_username || "").toLowerCase() === g.actor.username) mine[c.status] = (mine[c.status] || 0) + 1;
    }
    // The latest move on each open case — what the new owner reads first ("why is
    // this chat with me?"): a transfer's reason, a break, a call-center handoff, the
    // manager's note when he hands an escalation back.
    const openIds = cases.filter((c) => !c.closed_at).map((c) => c.id);
    const moves: Record<number, { kind: string; reason: string | null; from: string | null; to: string | null; by: string | null; at: string }> = {};
    for (let i = 0; i < openIds.length; i += 150) {
      const { data } = await supportDb()!
        .from("support_case_events")
        .select("case_id, kind, reason, from_agent_name, to_agent_name, actor_name, at")
        .in("case_id", openIds.slice(i, i + 150))
        .in("kind", ["transfer", "break_move", "assigned", "auto_assigned", "escalation_returned", "escalated"])
        .order("at", { ascending: false })
        .limit(2000);
      for (const e of data || []) {
        if (moves[e.case_id as number]) continue;
        moves[e.case_id as number] = { kind: e.kind as string, reason: (e.reason as string) || null, from: (e.from_agent_name as string) || null, to: (e.to_agent_name as string) || null, by: (e.actor_name as string) || null, at: e.at as string };
      }
    }
    // "عميل تجديد (device)": every renewal customer, labelled wherever they appear.
    const renewals: Record<string, { device: string | null; product: string | null; plan: string | null; status: string; due: string | null }> = {};
    const { data: ren } = await supportDb()!
      .from("support_renewals")
      .select("customer_phone, device, product, plan, status, renewal_due")
      .order("renewal_due", { ascending: true, nullsFirst: true })
      .limit(10000);
    for (const r of ren || []) {
      renewals[r.customer_phone as string] = { device: (r.device as string) || null, product: (r.product as string) || null, plan: (r.plan as string) || null, status: r.status as string, due: (r.renewal_due as string) || null };
    }
    return NextResponse.json({
      ok: true,
      moves,
      renewals,
      me: { username: g.actor.username, manager: g.actor.manager },
      settings,
      counts,
      mine,
      unassigned: cases.filter((c) => !c.closed_at && !c.owner_username).length,
      cases,
      team: roster,
    });
  } catch (err) {
    return supportFail(err);
  }
}
