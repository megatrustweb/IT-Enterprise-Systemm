import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";
import { listAgents } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/call-center/manager/recordings
 *   ?dept=sanad|sales|support|all &agent= &number= &disposition= &from= &to= &limit=
 *
 * Real call records (cc_cdr) with their recording files, scoped to the chosen
 * department's agents, so the Call Center Manager can review/listen to any of
 * the three teams — and ONLY the agent extensions, nothing else. Manager only.
 */
const DISPOSITIONS: Record<string, { col: "disposition" | "direction"; val: string }> = {
  answered: { col: "disposition", val: "ANSWERED" },
  no_answer: { col: "disposition", val: "NO ANSWER" },
  busy: { col: "disposition", val: "BUSY" },
  failed: { col: "disposition", val: "FAILED" },
  inbound: { col: "direction", val: "in" },
};

export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: true, rows: [] });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const q = request.nextUrl.searchParams;
  const dept = String(q.get("dept") || "all").toLowerCase();
  const agent = String(q.get("agent") || "").trim();
  const number = String(q.get("number") || "").replace(/\D/g, "");
  const disposition = String(q.get("disposition") || "all").toLowerCase();
  const from = q.get("from");
  const to = q.get("to");
  const limit = Math.min(Math.max(Number(q.get("limit") || 300), 1), 2000);

  // Resolve the department -> its agent usernames.
  const { data: all } = await listAgents();
  const agents = all || [];
  const inDept = (a: { brand?: string | null; team?: string | null }) => {
    const brand = String(a.brand || ""); const team = String(a.team || "");
    if (dept === "sanad") return brand === "sanad";
    if (dept === "sales") return team === "call_center" && ["birdie", "melsya", "uae"].includes(brand);
    if (dept === "support") return team === "birdie_support";
    return true; // all
  };
  const nameByUser = new Map(agents.map((a) => [String(a.username), String(a.display_name || a.username)]));
  const deptUsers = agents.filter(inDept).map((a) => String(a.username));
  const scopeUsers = agent ? deptUsers.filter((u) => u === agent) : deptUsers;
  if (!scopeUsers.length) return NextResponse.json({ ok: true, rows: [], agents: [] });

  let query = supabase
    .from("cc_cdr")
    .select("uniqueid, calldate, agent_username, agent_extension, direction, customer_number, billsec, disposition, recordingfile")
    .in("agent_username", scopeUsers)
    .order("calldate", { ascending: false })
    .limit(limit);

  const d = DISPOSITIONS[disposition];
  if (d) query = query.eq(d.col, d.val);
  if (number) query = query.ilike("customer_number", `%${number}%`);
  if (from) query = query.gte("calldate", from);
  if (to) query = query.lte("calldate", to);

  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  const rows = (data || []).map((r) => ({
    ...r,
    agent_name: nameByUser.get(String(r.agent_username)) || r.agent_username,
    hasRecording: Boolean(r.recordingfile),
  }));

  // Agents present in this department (for the UI's agent selector).
  const deptAgentList = agents.filter(inDept).map((a) => ({ username: String(a.username), name: String(a.display_name || a.username) }));
  return NextResponse.json({ ok: true, rows, agents: deptAgentList });
}
