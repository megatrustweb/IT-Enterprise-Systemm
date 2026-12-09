import { NextResponse, type NextRequest } from "next/server";
import { readSession } from "@/lib/session";
import { campaignStats } from "@/lib/campaign-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/whatsapp/campaign/stats — what every recent campaign actually did: progress,
 * delivery and read state, replies, hour-by-hour sends and the reasons for every failure.
 * Read-only. Phone numbers never leave the server (the page gets the last 3 digits).
 *
 * The people who run or watch campaigns: admins, managers and supervisors, and the
 * campaign-monitor team. A plain sales agent is refused.
 */
function canView(req: NextRequest): boolean | null {
  const s = readSession(req);
  if (!s?.u) return null;
  const r = String(s.r || "").toLowerCase();
  const ar = String(s.ar || "").toLowerCase();
  const t = String(s.t || "").toLowerCase();
  return r === "admin" || r === "manager" || ar === "manager" || ar === "supervisor" || ar === "monitor" || t === "campaign_monitor";
}

export async function GET(req: NextRequest) {
  const allowed = canView(req);
  if (allowed === null) return NextResponse.json({ ok: false, error: "not signed in" }, { status: 401 });
  if (!allowed) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  try {
    const body = await campaignStats();
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "stats failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
