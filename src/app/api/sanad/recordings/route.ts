import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { listAgentRecordings } from "@/lib/sanad-recordings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sanad/recordings?date=YYYY-MM-DD[&agent=]
 * The signed-in agent's own call recordings for a day. A manager may pass ?agent=.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  const q = request.nextUrl.searchParams;
  const requested = String(q.get("agent") || "").trim();
  // Only a manager can view another agent's recordings; everyone else gets their own.
  const agentUsername = requested && canManageCallCenter(session) ? requested : session.u;

  const date = String(q.get("date") || "").trim() || new Date().toISOString().slice(0, 10);
  try {
    const recordings = await listAgentRecordings(agentUsername, date);
    return NextResponse.json({ ok: true, date, agent: agentUsername, recordings });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
