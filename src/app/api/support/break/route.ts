import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { startBreak, endBreak } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/support/break { on: boolean, username? } — own break, or the manager for anyone. */
export async function POST(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  try {
    const b = (await request.json().catch(() => ({}))) as { on?: boolean; username?: string };
    const who = String(b.username || g.actor.username).toLowerCase();
    const res = b.on ? await startBreak(who, g.actor) : await endBreak(who, g.actor);
    return NextResponse.json({ ok: true, ...res });
  } catch (err) {
    return supportFail(err);
  }
}
