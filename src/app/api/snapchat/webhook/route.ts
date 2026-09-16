import { NextRequest, NextResponse } from "next/server";
import { handleSnapWebhook } from "@/lib/snapchat-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST — Snap delivers each Lead Form submission here (HMAC-signed per form). */
export async function POST(request: NextRequest) {
  try {
    const raw = await request.text();
    const { status, result } = await handleSnapWebhook(raw, request.headers);
    return NextResponse.json({ ok: status === 200, result }, { status });
  } catch (error) {
    const message = error instanceof Error ? error.message : "webhook error";
    console.error("[Snap webhook] error:", message);
    // 500 so Snap retries a lead we failed to store instead of dropping it.
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
