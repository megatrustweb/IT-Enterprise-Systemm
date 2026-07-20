import { NextRequest, NextResponse } from "next/server";
import { checkSendCooldown, cooldownMessage } from "@/lib/whatsapp-send-cooldown";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/whatsapp/send-cooldown?phone=... — proactive anti-ban cooldown status. */
export async function GET(request: NextRequest) {
  const phone = request.nextUrl.searchParams.get("phone") || "";
  if (!phone) {
    return NextResponse.json({ ok: true, allowed: true, remainingMinutes: 0 });
  }
  const result = await checkSendCooldown(phone);
  return NextResponse.json({
    ok: true,
    allowed: result.allowed,
    remainingMinutes: result.remainingMinutes,
    message: result.allowed ? null : cooldownMessage(result.remainingMinutes),
  });
}
