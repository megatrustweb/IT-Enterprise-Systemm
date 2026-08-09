import { NextRequest, NextResponse } from "next/server";
import { brandToInstance } from "@/lib/whatsapp-evolution";
import { checkSendAllowed, randomSendDelayMs } from "@/lib/whatsapp-rate-limit";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/whatsapp/rate-limit?brand=sanad — usage, caps, remaining. */
export async function GET(request: NextRequest) {
  if (!readSession(request)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const brand = request.nextUrl.searchParams.get("brand") || "sanad";
  const instance = brandToInstance(brand) || brand;
  try {
    const check = await checkSendAllowed(instance);
    return NextResponse.json({
      ok: true,
      instance,
      allowed: check.allowed,
      reason: check.reason,
      usage: check.usage,
      limits: check.limits,
      remaining: check.remaining,
      warmup: check.warmup,
      suggestedDelayMs: randomSendDelayMs(check.limits),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "rate-limit check failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
