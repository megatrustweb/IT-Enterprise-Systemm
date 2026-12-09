import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { supportDashboard, type Period } from "@/lib/support-reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/support/dashboard?period=day|week|month|custom&from=&to= — manager. */
export async function GET(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  const p = request.nextUrl.searchParams;
  try {
    return NextResponse.json({ ok: true, ...(await supportDashboard((p.get("period") as Period) || "day", p.get("from"), p.get("to"))) });
  } catch (err) {
    return supportFail(err);
  }
}
