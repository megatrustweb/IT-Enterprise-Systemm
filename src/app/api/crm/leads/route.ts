import { NextRequest, NextResponse } from "next/server";
import { fetchSuiteCrmActiveLeads } from "@/lib/suitecrm-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  const searchParams = request.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 50), 1), 200);
  const includeInactive = searchParams.get("includeInactive") === "true";

  try {
    const result = await fetchSuiteCrmActiveLeads({ limit, includeInactive });

    return NextResponse.json({
      ok: true,
      count: result.leads.length,
      leads: result.leads,
      meta: result.meta,
      links: result.links,
      fetchedAt: result.fetchedAt,
      tokenExpiresAt: result.tokenExpiresAt,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown SuiteCRM error";
    console.error("[API /api/crm/leads]", message);

    return NextResponse.json(
      {
        ok: false,
        error: "SUITECRM_LEADS_FETCH_FAILED",
        message,
        leads: [],
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}
