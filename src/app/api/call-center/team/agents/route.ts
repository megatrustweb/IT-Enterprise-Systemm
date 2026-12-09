import type { NextRequest } from "next/server";
import { createAgent, teamRoute, updateAgent } from "@/lib/team-agents-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Creating can wait on the PBX provisioning script (up to 90 s), like the legacy page.
export const maxDuration = 120;

/**
 * POST /api/call-center/team/agents — CreateAgentRequest → CreateAgentResponse
 * A new call-center, moderation or support agent: login (bcrypt password, never the
 * shared default; an existing login only when it is the same person by email), agent
 * row (insert only — an existing agent is a 409, never overwritten), lines, and the
 * PBX extension when asked. The password is in the response once.
 */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => createAgent(actor, body), { body: true });
}

/**
 * PATCH /api/call-center/team/agents — UpdateAgentRequest → UpdateAgentResponse
 * Name, team, role, primary brand, pages, extension. Never the status. A change to
 * role, team, brand or pages signs the agent out so the new access takes effect; a new
 * extension the PBX does not have yet is created there.
 */
export async function PATCH(request: NextRequest) {
  return teamRoute(request, (actor, body) => updateAgent(actor, body), { body: true });
}
