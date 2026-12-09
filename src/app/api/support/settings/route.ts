import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { getSettings, updateSettings } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  return NextResponse.json({ ok: true, settings: await getSettings() });
}

/** POST /api/support/settings { distribution_mode?, no_answer_hour? } — manager. */
export async function POST(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  try {
    const b = (await request.json().catch(() => ({}))) as { distribution_mode?: "round_robin" | "least_load"; no_answer_hour?: number };
    return NextResponse.json({ ok: true, settings: await updateSettings(b, g.actor) });
  } catch (err) {
    return supportFail(err);
  }
}
