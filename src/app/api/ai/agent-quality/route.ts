import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { campaignPoolUsernames } from "@/lib/campaign-pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * GET /api/ai/agent-quality  → per-agent averages from the AI analyses, so the
 * dashboard can show who is doing well and who needs training. Monitor/manager only.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!isReadOnlyMonitor(session) && !canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const { data: rows } = await supabase
    .from("conversation_ai_analysis")
    .select("owner_username, response_quality, customer_satisfaction, sales_likelihood, needs_training");

  // Only campaign-pool agents count (exclude Support etc.).
  const pool = await campaignPoolUsernames(supabase);

  const { data: agents } = await supabase.from("call_center_agents").select("username, display_name");
  const nameByUser = new Map<string, string>();
  for (const a of agents || []) nameByUser.set(String((a as { username: string }).username).toLowerCase(), String((a as { display_name?: string }).display_name || (a as { username: string }).username));

  type Acc = { n: number; q: number; s: number; sale: number; train: number };
  const byAgent = new Map<string, Acc>();
  let total = 0;
  const overall: Acc = { n: 0, q: 0, s: 0, sale: 0, train: 0 };
  for (const r of (rows || []) as {
    owner_username: string | null;
    response_quality: number | null;
    customer_satisfaction: number | null;
    sales_likelihood: number | null;
    needs_training: boolean | null;
  }[]) {
    const u = String(r.owner_username || "").toLowerCase();
    if (!u || !pool.has(u)) continue;
    const a = byAgent.get(u) || { n: 0, q: 0, s: 0, sale: 0, train: 0 };
    a.n++;
    a.q += Number(r.response_quality) || 0;
    a.s += Number(r.customer_satisfaction) || 0;
    a.sale += Number(r.sales_likelihood) || 0;
    a.train += r.needs_training ? 1 : 0;
    byAgent.set(u, a);
    overall.n++;
    overall.q += Number(r.response_quality) || 0;
    overall.s += Number(r.customer_satisfaction) || 0;
    overall.sale += Number(r.sales_likelihood) || 0;
    overall.train += r.needs_training ? 1 : 0;
    total++;
  }

  const agentsOut = Array.from(byAgent.entries())
    .map(([username, a]) => ({
      username,
      name: nameByUser.get(username) || username,
      analyzed: a.n,
      quality: Math.round(a.q / a.n),
      satisfaction: Math.round(a.s / a.n),
      salesLikelihood: Math.round(a.sale / a.n),
      needsTraining: a.train,
    }))
    .sort((x, y) => y.quality - x.quality);

  return NextResponse.json({
    ok: true,
    analyzedTotal: total,
    overall: overall.n
      ? {
          quality: Math.round(overall.q / overall.n),
          satisfaction: Math.round(overall.s / overall.n),
          salesLikelihood: Math.round(overall.sale / overall.n),
          needsTraining: overall.train,
        }
      : null,
    agents: agentsOut,
  });
}
