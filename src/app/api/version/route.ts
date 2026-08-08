import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Stamped once when the server process starts. A deploy runs `pm2 reload`, which
// starts a fresh process → a new value here → open browser tabs notice the
// mismatch and offer to reload, so nobody stays stuck on a stale build.
const BOOT = Date.now();

export async function GET() {
  return NextResponse.json({ boot: BOOT }, { headers: { "Cache-Control": "no-store" } });
}
