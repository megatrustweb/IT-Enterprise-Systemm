import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { nextFreeExtension } from "@/lib/pbx-provision";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/call-center/next-extension — the next free SIP extension to suggest
 *  when onboarding an agent. Manager/admin only. */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const ext = await nextFreeExtension();
  return NextResponse.json({ ok: true, extension: ext });
}
