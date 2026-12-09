import type { NextRequest } from "next/server";
import { teamRoute } from "@/lib/team-agents-server";
import { addMetaNumber, discoverMetaNumbers } from "@/lib/whatsapp-lines-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Admin only (refused for everyone else inside the handlers).
 * GET  → MetaDiscoverResponse: the numbers in the Meta accounts our token manages.
 * POST MetaAddRequest → MetaAddResponse: register (only if needed, with the PIN), subscribe
 *      the webhook and add the number to the system, replies-only unless told otherwise.
 */
export async function GET(request: NextRequest) {
  return teamRoute(request, (actor) => discoverMetaNumbers(actor));
}

export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => addMetaNumber(actor, body), { body: true });
}
