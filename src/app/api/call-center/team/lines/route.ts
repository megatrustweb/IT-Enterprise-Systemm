import type { NextRequest } from "next/server";
import { setAgentLine, teamRoute } from "@/lib/team-agents-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/call-center/team/lines — SetLineRequest → SetLineResponse
 * Put an agent on, or take them off, one line's routing list (.data distribute_to).
 * Takes effect on the next lead. Only editable lines, only agents whose caps allow it.
 */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => setAgentLine(actor, body), { body: true });
}
