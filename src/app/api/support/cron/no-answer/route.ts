import { NextResponse, type NextRequest } from "next/server";
import { isValidCronKey } from "@/lib/cron-key";
import { readSession } from "@/lib/session";
import { isSupportManager, noAnswerSweep } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The No Answer rule alone: the cron key, or the support manager pressing "run now" (?force=1). */
export async function POST(request: NextRequest) {
  const manager = isSupportManager(readSession(request));
  if (!isValidCronKey(request) && !manager) return NextResponse.json({ ok: false }, { status: 403 });
  const force = request.nextUrl.searchParams.get("force") === "1";
  return NextResponse.json({ ok: true, ...(await noAnswerSweep({ force })) });
}
