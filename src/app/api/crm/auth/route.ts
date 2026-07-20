import { NextResponse } from "next/server";
import { testCrmDbConnection } from "@/lib/suitecrm-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const startedAt = Date.now();

  try {
    const db = await testCrmDbConnection();

    return NextResponse.json({
      ok: true,
      mode: "direct-db",
      authenticated: true,
      db,
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM DB error";
    console.error("[API /api/crm/auth]", message);

    return NextResponse.json(
      {
        ok: false,
        mode: "direct-db",
        authenticated: false,
        message,
        checkedAt: new Date().toISOString(),
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}
