import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { runSupportAnalysis, listSupportReports, getSupportReport } from "@/lib/support-ai";
import type { Period } from "@/lib/support-reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

/** GET /api/support/ai-analysis[?id=] — past reports (and one in full). Manager. */
export async function GET(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  try {
    const id = Number(request.nextUrl.searchParams.get("id") || 0);
    const list = await listSupportReports();
    const report = id ? await getSupportReport(id) : list[0] ? await getSupportReport(list[0].id as number) : null;
    return NextResponse.json({ ok: true, list, report });
  } catch (err) {
    return supportFail(err);
  }
}

/** POST /api/support/ai-analysis { period, from?, to? } — run Claude now (20-90 s). Manager. */
export async function POST(request: NextRequest) {
  const g = supportGuard(request, { manager: true });
  if (g.res) return g.res;
  try {
    const b = (await request.json().catch(() => ({}))) as { period?: Period; from?: string; to?: string; lang?: string };
    const report = await runSupportAnalysis(b.period || "week", b.from, b.to, { username: g.actor.username, name: g.actor.name }, b.lang === "en" ? "en" : "ar");
    if (report?.error) return NextResponse.json({ ok: false, error: `التحليل ما كملش: ${report.error}`, error_en: `The analysis did not finish: ${report.error}`, report });
    return NextResponse.json({ ok: true, report });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("ANTHROPIC_API_KEY")) return NextResponse.json({ ok: false, error: "مفتاح Claude مش متظبط على السيرفر.", error_en: "The Claude key is not set on the server." });
    return supportFail(err);
  }
}
