import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { listQueue, queueCounts } from "@/lib/agent-lead-queue-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/crm/leads/queue — the signed-in agent's own lead dialing queue
 * (open leads, pending first + retries at the bottom) plus the {total, done,
 * remaining} counter.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  const uname = String(session?.u || "").toLowerCase();
  if (!uname) return NextResponse.json({ ok: false, error: "unauthorized", leads: [], counts: { total: 0, done: 0, remaining: 0 } }, { status: 401 });

  const [leads, counts] = await Promise.all([listQueue(uname), queueCounts(uname)]);
  return NextResponse.json({ ok: true, leads, counts });
}
