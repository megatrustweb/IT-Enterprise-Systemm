import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { updateAgentStatus } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/call-center/manager/agent
 *   { username, action: "pause" | "activate" }
 *
 * Manager control: pause or re-activate a call-center agent. Manager/admin only.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { username?: string; action?: string } | null;
  const username = String(body?.username || "").trim();
  const action = String(body?.action || "").trim().toLowerCase();
  if (!username || (action !== "pause" && action !== "activate")) {
    return NextResponse.json({ ok: false, error: "username and action (pause|activate) required" }, { status: 400 });
  }

  const { data, error } = await updateAgentStatus(username, action === "pause" ? "paused" : "active");
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, agent: { username: data?.username, status: data?.status } });
}
