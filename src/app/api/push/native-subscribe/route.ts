import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { saveNativeToken, removeNativeToken } from "@/lib/native-push-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/push/native-subscribe  { token, platform }
 * Registers the Mega Chat mobile app's Expo push token for the signed-in agent, so
 * the server can alert this device on a new customer message. Additive — parallel to
 * the web push_subscriptions flow, nothing existing changes.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as
    | { token?: string; platform?: string }
    | null;
  const token = body?.token?.trim();
  if (!token) return NextResponse.json({ ok: false, error: "token required" }, { status: 400 });

  const ok = await saveNativeToken({
    username: session.u,
    team: session.t ?? null,
    token,
    platform: body?.platform ?? null,
  });
  return NextResponse.json({ ok });
}

/** DELETE /api/push/native-subscribe  { token }  — on logout / token change. */
export async function DELETE(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { token?: string } | null;
  if (body?.token) await removeNativeToken(body.token.trim());
  return NextResponse.json({ ok: true });
}
