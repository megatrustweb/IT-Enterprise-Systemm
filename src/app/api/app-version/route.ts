import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Which build THIS running process is serving. Cached after the first read —
 * it cannot change without a new process (a deploy starts one), so re-reading
 * the file on every poll would be pure waste.
 */
let cachedBuildId: string | null = null;

function currentBuildId(): string {
  if (cachedBuildId) return cachedBuildId;
  try {
    cachedBuildId = fs.readFileSync(path.join(process.cwd(), ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    // No BUILD_ID file (dev server) — fall back to the process start time, which is
    // still unique per process and good enough to detect "the server restarted".
    cachedBuildId = String(process.pid) + ":" + String(process.uptime() | 0);
  }
  return cachedBuildId;
}

/**
 * GET /api/app-version
 * Polled by every signed-in tab so it can notice a deploy happened and reload
 * itself at a moment that won't interrupt the agent — see BuildWatcher.
 */
export async function GET() {
  return NextResponse.json({ buildId: currentBuildId() });
}
