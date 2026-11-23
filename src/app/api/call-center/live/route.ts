import { NextResponse, type NextRequest } from "next/server";
import { liveFeed, liveGate } from "@/lib/live-dashboard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET /api/call-center/live[?cursor=…][&snapshot=1] → LiveResponse
 *
 * The Live Dashboard's feed: what happened since `cursor` (or in the last hour, the first
 * time), and every half minute the picture around it. Read-only, and cheap by construction:
 * every viewer reads one shared cache that refreshes at most every few seconds and only while
 * somebody is asking (see lib/live-dashboard.ts).
 *
 * The owner, or a call-center manager confirmed against the live row -- the Agents page's gate.
 */
export async function GET(request: NextRequest) {
  try {
    const refused = await liveGate(request);
    if (refused) return refused;
    const params = request.nextUrl.searchParams;
    const cursor = params.get("cursor");
    const result = await liveFeed({
      cursor: cursor && cursor.length <= 40 ? cursor : null,
      snapshot: params.get("snapshot") === "1",
    });
    return NextResponse.json(result, { headers: NO_STORE });
  } catch (err) {
    console.error("[live-dashboard] request failed:", err instanceof Error ? err.message : String(err));
    return NextResponse.json(
      { ok: false, error: "server_error", messageAr: "حصلت مشكلة في السيرفر — جرّب تاني", messageEn: "Server error — please try again" },
      { status: 500, headers: NO_STORE },
    );
  }
}
