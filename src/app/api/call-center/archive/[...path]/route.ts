import type { NextRequest } from "next/server";
import { archiveRoute } from "@/lib/customer-archive-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/call-center/archive/** — the customer archive (Asmaa Ahmed's page).
 * GET  summary | agents | pool | history | chat | thumb   (?brand=melsya)
 * POST count | plan | distribute | deliver | undo          (JSON, same-origin)
 * Owner or an archive manager only (live check); see lib/customer-archive-server.ts.
 */
export async function GET(request: NextRequest, ctx: { params: Promise<{ path?: string[] }> }) {
  const { path } = await ctx.params;
  return archiveRoute(request, path || []);
}

export async function POST(request: NextRequest, ctx: { params: Promise<{ path?: string[] }> }) {
  const { path } = await ctx.params;
  return archiveRoute(request, path || []);
}
