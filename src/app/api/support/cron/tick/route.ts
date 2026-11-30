import { NextResponse, type NextRequest } from "next/server";
import { isValidCronKey } from "@/lib/cron-key";
import { noAnswerSweep, assignWaiting } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every minute (cron): the 5 PM No Answer rule (acts once a day) + cases waiting for an agent. */
export async function POST(request: NextRequest) {
  if (!isValidCronKey(request)) return NextResponse.json({ ok: false }, { status: 403 });
  const noAnswer = await noAnswerSweep();
  const waiting = await assignWaiting();
  return NextResponse.json({ ok: true, noAnswer, waiting });
}
