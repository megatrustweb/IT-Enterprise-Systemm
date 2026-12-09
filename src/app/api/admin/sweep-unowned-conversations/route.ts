import { NextResponse, type NextRequest } from "next/server";
import { sweepUnownedConversations } from "@/lib/customer-owners-db";
import { isValidCronKey } from "@/lib/cron-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cron entrypoint: reconciliation sweep for real, non-archived, non-group
 * conversations (excluding the birdie_respond backlog, which the separate
 * daily-drip cron already drains on its own schedule) that ended up with no row
 * in customer_owners at all — typically because autoDistributeInbound found no
 * eligible agent for that brand at the exact moment the first message arrived
 * (see sweepUnownedConversations / autoDistributeInbound in
 * src/lib/customer-owners-db.ts).
 *
 * Protected exactly like /api/support/csat/scan: called by a server crontab with
 * the shared secret in the x-cron-key header (CRON_KEY — see src/lib/cron-key.ts).
 *
 * NOTE for whoever wires up the crontab entry: this path must ALSO be added to
 * CRON_PATHS in src/lib/api-public-routes.ts. Without that, middleware.ts's
 * deny-by-default wall answers 401 before the request ever reaches here — the
 * same requirement already satisfied there for campaign/process, evolution/monitor
 * and support/csat/scan.
 */
export async function POST(req: NextRequest) {
  if (!isValidCronKey(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  try {
    const res = await sweepUnownedConversations();
    return NextResponse.json({ ok: true, ...res });
  } catch (error: unknown) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "sweep failed" },
      { status: 500 },
    );
  }
}
