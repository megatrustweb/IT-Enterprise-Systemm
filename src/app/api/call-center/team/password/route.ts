import type { NextRequest } from "next/server";
import { setAgentPassword, teamRoute } from "@/lib/team-agents-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/call-center/team/password — SetPasswordRequest → SetPasswordResponse
 * Sets a new password (generated when empty) through change_employee_password, so
 * the old password stops working through BOTH login doors, then signs the agent out
 * of every open session. The new password is in the response once and never logged.
 */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => setAgentPassword(actor, body), { body: true });
}
