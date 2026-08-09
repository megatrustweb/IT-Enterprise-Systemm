import { NextRequest, NextResponse } from "next/server";
import { runWhatsAppMonitor } from "@/lib/whatsapp-monitor";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Allowed for the server cron (shared key) or any signed-in user (UI live check). */
function authed(req: NextRequest): boolean {
  const key = req.headers.get("x-cron-key");
  if (key && process.env.WA_EMBED_SECRET && key === process.env.WA_EMBED_SECRET) return true;
  return Boolean(readSession(req));
}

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
export async function GET(req: NextRequest) {
  try {
    if (!authed(req)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    return await handle();
  } catch (error) {
    const message = error instanceof Error ? error.message : "monitor failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!authed(req)) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    return await handle();
  } catch (error) {
    const message = error instanceof Error ? error.message : "monitor failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
