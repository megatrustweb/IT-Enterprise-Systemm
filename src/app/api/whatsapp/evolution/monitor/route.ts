import { NextRequest, NextResponse } from "next/server";
import { runWhatsAppMonitor } from "@/lib/whatsapp-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle() {
  // new Date() is fine at runtime (this is not a workflow script).
  const nowIso = new Date().toISOString();
  const results = await runWhatsAppMonitor(nowIso);
  const disconnected = results.filter((r) => !r.connected).map((r) => r.instance);
  return NextResponse.json({
    ok: true,
    checkedAt: nowIso,
    numbers: results,
    connected: results.filter((r) => r.connected).length,
    disconnected,
  });
}

// Called by the server-side cron (and usable from the UI for a live check).
export async function GET(_req: NextRequest) {
  try {
    return await handle();
  } catch (error) {
    const message = error instanceof Error ? error.message : "monitor failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(_req: NextRequest) {
  try {
    return await handle();
  } catch (error) {
    const message = error instanceof Error ? error.message : "monitor failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
