import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { redistributeAgentLeads } from "@/lib/customer-owners-db";
import { updateAgentStatus } from "@/lib/call-center-agents-db";
import { normalizeAgentUsername } from "@/lib/agent-username";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/call-center/agents/redistribute  { from, pause? }  (admin-only)
 * Spreads every lead owned by `from` evenly across the rest of the eligible team.
 * With pause:true it also suspends `from` (takes them out of new-lead rotation).
 */
export async function POST(request: NextRequest) {
  try {
    const session = readSession(request);
    if (session?.r !== "admin") {
      return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
    }
    const body = (await request.json().catch(() => null)) as { from?: string; pause?: boolean } | null;
    const from = normalizeAgentUsername(body?.from || "");
    if (!from) {
      return NextResponse.json({ ok: false, message: "from is required" }, { status: 400 });
    }

    const res = await redistributeAgentLeads(from);
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: res.error || "redistribution failed" }, { status: 502 });
    }

    let paused = false;
    if (body?.pause) {
      const { error } = await updateAgentStatus(from, "paused");
      paused = !error;
    }

    return NextResponse.json({ ok: true, from, moved: res.moved, distribution: res.distribution, pool: res.pool, paused });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return NextResponse.json({ ok: false, message }, { status: 500 });
  }
}
