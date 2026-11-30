import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { heartbeat, assignWaiting } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/support/presence — "I am here", every minute from the support page/app. */
export async function POST(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  try {
    await heartbeat(g.actor.username);
    // Someone just came online: cases that waited for anyone can go out now.
    await assignWaiting();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return supportFail(err);
  }
}
