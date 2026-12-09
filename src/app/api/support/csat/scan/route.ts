import { NextResponse, type NextRequest } from "next/server";
import { sendCsatSurveys } from "@/lib/support-csat";
import { isValidCronKey } from "@/lib/cron-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cron entrypoint: sends the CSAT survey for recently-closed tickets that have
 * not been surveyed yet. Called by a server crontab every ~10 minutes with the
 * shared secret in the x-cron-key header (CRON_KEY — see src/lib/cron-key.ts).
 */
export async function GET(req: NextRequest) {
  if (!isValidCronKey(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  // Off unless switched on (owner, 28 Nov 2026): no automatic message goes to a
  // support customer except the one sent when sales hands them over.
  if (process.env.SUPPORT_CSAT_ENABLED !== "1") {
    return NextResponse.json({ ok: true, disabled: true });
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
