import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageModerationLines } from "@/lib/session";
import { moderationLinesBoard, provisionModerationLine } from "@/lib/moderation-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Moderation WhatsApp Lines — Reem Youssif / Dr. Nessren only.
 * GET  → the board: every moderation agent with their six line slots and live state.
 * POST → provision one slot (create the Evolution instance + append its line config).
 * Linking (QR) is the companion /qr route. Identity is the signed session only.
 */

export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageModerationLines(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }
  const board = await moderationLinesBoard();
  return NextResponse.json(board);
}

export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canManageModerationLines(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "bad_request" }, { status: 400 });
  }
  const result = await provisionModerationLine({
    username: String(body.username || ""),
    slot: Number(body.slot),
    label: typeof body.label === "string" ? body.label : undefined,
    color: typeof body.color === "string" ? body.color : undefined,
  });
  if (!result.ok) {
    const status = result.error === "not_configured" ? 503 : 400;
    return NextResponse.json({ ok: false, message: result.message, error: result.error }, { status });
  }
  return NextResponse.json(result);
}
