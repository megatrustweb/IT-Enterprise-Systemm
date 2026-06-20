import { NextRequest, NextResponse } from "next/server";
import {
  normalizeCrmModule,
  resolveSuiteCrmAssignedUserId,
  updateCrmDbRecord,
} from "@/lib/suitecrm-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    module: string;
    id: string;
  }>;
};

export async function PATCH(request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

  try {
    const { module: moduleParam, id } = await context.params;
    const module = normalizeCrmModule(moduleParam);
    const assignedUserId = resolveSuiteCrmAssignedUserId(
      request.headers.get("x-ops-username") || "m_5000",
      request.headers.get("x-suitecrm-user-id"),
    );
    const body = (await request.json()) as { attributes?: Record<string, unknown> };
    const record = await updateCrmDbRecord(module, id, body.attributes || {}, { assignedUserId });

    return NextResponse.json({
      ok: true,
      record,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM update error";
    console.error("[API /api/crm/[module]/[id] PATCH]", message);

    return NextResponse.json(
      {
        ok: false,
        message,
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}
