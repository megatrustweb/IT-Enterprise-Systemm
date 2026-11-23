import type { NextRequest } from "next/server";
import { teamRoute } from "@/lib/team-agents-server";
import { pollRelink, startRelink } from "@/lib/whatsapp-lines-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/call-center/whatsapp-lines/relink  { line, mode: "qr" | "code" } → RelinkState
 * Starts re-linking an Evolution line that is really not linked (refused for a working or a
 * stuck line). GET ?line=&mode= is polled while the dialog is open: current QR, or "connected".
 */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => startRelink(actor, body), { body: true });
}

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  return teamRoute(request, (actor) => pollRelink(actor, q.get("line"), q.get("mode")));
}
