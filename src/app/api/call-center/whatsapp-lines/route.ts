import type { NextRequest } from "next/server";
import { teamRoute } from "@/lib/team-agents-server";
import { linesBoard } from "@/lib/whatsapp-lines-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/call-center/whatsapp-lines[?fresh=1] → LinesBoardResponse
 * Every live WhatsApp line with its real state and how long it has been connected. Read-only.
 * Call-center manager (live DB check) or the owner — the same gate as the Agents page.
 */
export async function GET(request: NextRequest) {
  const fresh = request.nextUrl.searchParams.get("fresh") === "1";
  return teamRoute(request, (actor) => linesBoard(actor, { fresh }));
}
