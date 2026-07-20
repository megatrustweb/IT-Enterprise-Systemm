import { NextRequest, NextResponse } from "next/server";
import { brandToInstance } from "@/lib/whatsapp-evolution";
import { getWarmupInfo, resetWarmup } from "@/lib/whatsapp-warmup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/whatsapp/warmup?brand=sanad — warm-up day + today's cap. */
export async function GET(request: NextRequest) {
  const brand = request.nextUrl.searchParams.get("brand") || "sanad";
  const instance = brandToInstance(brand) || brand;
  const warmup = await getWarmupInfo(instance);
  return NextResponse.json({ ok: true, instance, warmup });
}

/**
 * POST /api/whatsapp/warmup/reset  { brand }
 * Restart the warm-up clock — use when swapping in a brand-new number
 * (or recovering a previously banned one) so it ramps from day 1 again.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as { brand?: string; action?: string };
    const instance = brandToInstance(body.brand ?? null) || String(body.brand || "");
    if (!instance) return NextResponse.json({ ok: false, error: "brand is required" }, { status: 400 });

    await resetWarmup(instance, new Date().toISOString());
    const warmup = await getWarmupInfo(instance);
    return NextResponse.json({ ok: true, instance, warmup });
  } catch (error) {
    const message = error instanceof Error ? error.message : "warmup reset failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
