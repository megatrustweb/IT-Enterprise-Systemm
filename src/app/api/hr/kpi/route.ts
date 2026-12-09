import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";
import { KPI_METRICS, metricsForTeam, computeActuals, loadTargets, attainment } from "@/lib/kpi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * GET /api/hr/kpi?team=&period=YYYY-MM
 * Per-agent KPI scorecards + a department leaderboard: each metric's actual (auto
 * from system data) vs target, attainment %, and an overall weighted score.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  // Company-wide KPI scorecards are for whoever may open the HR page, not every agent.
  if (!(await sessionCanAccessPage(session, "/dashboard/hr"))) {
    return NextResponse.json({ ok: false, error: "forbidden", message: "صفحة الـKPI للإدارة بس." }, { status: 403 });
  }

  const team = String(req.nextUrl.searchParams.get("team") || "").toLowerCase();
  const now = new Date();
  const period = req.nextUrl.searchParams.get("period") || `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  // "Sanad" and "sales call center" are both team=call_center, split by brand.
  let q = supabase.from("call_center_agents").select("username, display_name, team, brand, role").neq("role", "manager");
  if (team === "sanad") q = q.eq("team", "call_center").eq("brand", "sanad");
  else if (team === "call_center") q = q.eq("team", "call_center").neq("brand", "sanad");
  else if (team) q = q.eq("team", team);
  const { data: agentsRaw } = await q;
  const agents = (agentsRaw || []) as Array<{ username: string; display_name: string; team: string; brand: string; role: string }>;

  const [actuals, targets] = await Promise.all([computeActuals(period), loadTargets(period)]);

  const rows = agents.map((ag) => {
    const uname = String(ag.username).toLowerCase();
    const av = actuals.get(uname) || {};
    const defs = metricsForTeam(ag.team);
    let scoreSum = 0;
    let weightSum = 0;
    const metrics = defs.map((m) => {
      const actual = Number(av[m.key] || 0);
      const t = targets.get(`${uname}|${m.key}`);
      const target = t ? t.target : m.defaultTarget;
      const weight = t ? t.weight : 1;
      const att = attainment(actual, target);
      scoreSum += att * weight;
      weightSum += weight;
      return { key: m.key, ar: m.ar, en: m.en, unit: m.unit, actual, target, weight, attainment: att };
    });
    const score = weightSum ? Math.round(scoreSum / weightSum) : 0;
    return { username: ag.username, name: ag.display_name, team: ag.team, brand: ag.brand, score, metrics };
  });

  rows.sort((a, b) => b.score - a.score);
  const avgScore = rows.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : 0;

  return NextResponse.json({
    ok: true,
    period,
    team: team || "all",
    metricsCatalog: KPI_METRICS,
    summary: { agents: rows.length, avgScore },
    rows,
  });
}
