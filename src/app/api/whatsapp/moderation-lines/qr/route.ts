import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageModerationLines } from "@/lib/session";
import { moderationLineLink } from "@/lib/moderation-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/whatsapp/moderation-lines/qr?line=<key>
 * The current QR image / pairing code for a moderation line that is linking, and
 * once it connects, phase:"connected" (the warm-up clock starts here). Polled by the
 * link dialog. Reem Youssif / Dr. Nessren only.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageModerationLines(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }
  const line = request.nextUrl.searchParams.get("line") || "";
  const state = await moderationLineLink(line);
  if (!state.ok) {
    return NextResponse.json({ ok: false, message: state.message, error: state.error }, { status: 400 });
  }
  return NextResponse.json(state);
}
