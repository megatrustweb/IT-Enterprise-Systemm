import { NextRequest, NextResponse } from "next/server";
import {
  createCrmDbRecord,
  fetchCrmDbModule,
  normalizeCrmModule,
  resolveSuiteCrmAssignedUserId,
} from "@/lib/suitecrm-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    module: string;
  }>;
};

export async function GET(_request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

  try {
    const { module: moduleParam } = await context.params;
    const module = normalizeCrmModule(moduleParam);
    const limit = Math.min(
      Math.max(Number(_request.nextUrl.searchParams.get("limit") ?? 100), 1),
      500,
    );
    // Admin CRM hub passes all=true to see every record (unscoped). Agents stay scoped.
    const showAll = _request.nextUrl.searchParams.get("all") === "true";
    const assignedUserId = resolveSuiteCrmAssignedUserId(
      _request.headers.get("x-ops-username") ||
        _request.nextUrl.searchParams.get("agent") ||
        "m_5000",
      _request.headers.get("x-suitecrm-user-id") ||
        _request.nextUrl.searchParams.get("suiteCrmUserId"),
    );
    const result = showAll
      ? await fetchCrmDbModule(module, limit, {})
      : await fetchCrmDbModule(module, limit, { assignedUserId });

    return NextResponse.json({
      ok: true,
      ...result,
      assignedUserId,
      count: result.records.length,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM module error";
    console.error("[API /api/crm/[module] GET]", message);

    return NextResponse.json(
      {
        ok: false,
        message,
        records: [],
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  const startedAt = Date.now();

  try {
    const { module: moduleParam } = await context.params;
    const module = normalizeCrmModule(moduleParam);
    const assignedUserId = resolveSuiteCrmAssignedUserId(
      request.headers.get("x-ops-username") || "m_5000",
      request.headers.get("x-suitecrm-user-id"),
    );
    const body = (await request.json()) as { attributes?: Record<string, unknown> };
    const record = await createCrmDbRecord(module, body.attributes || {}, { assignedUserId });

    return NextResponse.json({
      ok: true,
      record,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM create error";
    console.error("[API /api/crm/[module] POST]", message);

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
