import type { NextRequest } from "next/server";
import { teamRoute } from "@/lib/team-agents-server";
import { acceptNumber } from "@/lib/whatsapp-lines-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST { line } — admin only: the different number now on this line is its right number. */
export async function POST(request: NextRequest) {
  return teamRoute(request, (actor, body) => acceptNumber(actor, body), { body: true });
}
