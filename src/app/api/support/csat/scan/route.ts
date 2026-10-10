import { NextResponse, type NextRequest } from "next/server";
import { sendCsatSurveys } from "@/lib/support-csat";
import { safeEqual } from "@/lib/safe-compare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cron entrypoint: sends the CSAT survey for recently-closed tickets that have
 * not been surveyed yet. Called by a server crontab every ~10 minutes with the
 * shared secret in the x-cron-key header (same value as WA_EMBED_SECRET).
 */
export async function GET(req: NextRequest) {
  const key = req.headers.get("x-cron-key");
  const secret = process.env.WA_EMBED_SECRET;
  if (!safeEqual(key, secret)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const res = await sendCsatSurveys();
    return NextResponse.json({ ok: true, ...res });
  } catch (error: unknown) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "scan failed" },
      { status: 500 },
    );
  }
}
