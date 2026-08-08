import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { reassignAllOwnership } from "@/lib/customer-owners-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/call-center/manager/reassign  { from, to }
 * Move every customer owned by agent `from` to agent `to`. Manager/admin only.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { from?: string; to?: string } | null;
  const from = String(body?.from || "").trim();
  const to = String(body?.to || "").trim();
  if (!from || !to) {
    return NextResponse.json({ ok: false, error: "from and to are required" }, { status: 400 });
  }

  const result = await reassignAllOwnership(from, to);
  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error || "failed" }, { status: 400 });
  }
  return NextResponse.json({ ok: true, moved: result.moved });
}
