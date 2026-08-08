import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { markQueueOutcome } from "@/lib/agent-lead-queue-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/crm/leads/queue/outcome  { phone, answered, talkSeconds }
 * The agent finished a call to a queued number. A real conversation (answered ≥
 * 50s) marks the lead DONE (drops off the list); anything shorter or unanswered
 * pushes it to the bottom for another attempt.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  const uname = String(session?.u || "").toLowerCase();
  if (!uname) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as
    | { phone?: string; answered?: boolean; talkSeconds?: number }
    | null;
  const phone = String(body?.phone || "").replace(/[^\d]/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  const res = await markQueueOutcome(uname, phone, {
    answered: Boolean(body?.answered),
    talkSeconds: Math.max(0, Number(body?.talkSeconds || 0)),
  });
  if (!res) return NextResponse.json({ ok: false, error: "not_in_queue" }, { status: 200 });
  return NextResponse.json({ ok: true, status: res.status });
}
