import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/hr/kpi/target  { agent_username, metric_key, period, target, weight }
 * Manager/admin sets an employee's monthly KPI target (+ weight) for a metric.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  const allowed = String(session?.r || "").toLowerCase() === "admin" || canManageCallCenter(session);
  if (!session?.u || !allowed) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  const b = (await req.json().catch(() => null)) as
    | { agent_username?: string; metric_key?: string; period?: string; target?: number; weight?: number }
    | null;
  const agent_username = String(b?.agent_username || "").toLowerCase();
  const metric_key = String(b?.metric_key || "");
  const period = String(b?.period || "");
  if (!agent_username || !metric_key || !period) {
    return NextResponse.json({ ok: false, error: "agent_username, metric_key, period required" }, { status: 400 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const { error } = await supabase.from("kpi_targets").upsert(
    {
      agent_username, metric_key, period,
      target: Math.max(0, Number(b?.target || 0)),
      weight: Math.max(0, Number(b?.weight ?? 1)),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "agent_username,metric_key,period" },
  );
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
