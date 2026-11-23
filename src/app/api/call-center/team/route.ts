import type { NextRequest } from "next/server";
import { listTeam, teamRoute } from "@/lib/team-agents-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/call-center/team → TeamListResponse
 * Every agent of every team (call center, moderation, support, monitors) with their
 * book (owned · hot · on loan · new in 7 days · unread), the lines they receive leads
 * from, the grantable pages, and what the caller may do to each one. Call-center
 * manager (live DB check) or the owner only.
 */
export async function GET(request: NextRequest) {
  return teamRoute(request, (actor) => listTeam(actor));
}
