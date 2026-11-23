import type { NextRequest } from "next/server";
import { activateAgent, teamRoute } from "@/lib/team-agents-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * POST /api/call-center/team/activate — ActivateRequest → ActivateResponse
 * Re-activates the account; with restore, brings back the customers the last
 * suspension moved that are still with the agents they went to, untouched since.
 * Every activation ends that suspension's batch, so it is never offered again. A dry
 * run writes nothing, so it is allowed before the manager has changed her own password.
 */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => activateAgent(actor, body), { body: true, allowDryRun: true });
}
