import type { NextRequest } from "next/server";
import { suspendAgent, teamRoute } from "@/lib/team-agents-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST /api/call-center/team/suspend — SuspendRequest → SuspendResponse
 * dryRun: the plan only, no writes. Otherwise: pause first, sign out, drop push
 * registrations, then keep / spread equally over the team / move to one agent.
 * A partial failure answers 500 with what moved and the batchId; sending the same
 * request again finishes the rest. Executions run one at a time; a dry run writes
 * nothing, so it is allowed before the manager has changed her own password.
 */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => suspendAgent(actor, body), { body: true, allowDryRun: true });
}
