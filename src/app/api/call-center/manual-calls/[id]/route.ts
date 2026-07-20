import { NextResponse } from "next/server";
import { EGYPT_CALLS_TABLE, getCallCenterTable, updateCallCenterLog } from "@/lib/call-center-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const table = getCallCenterTable(body?.table || EGYPT_CALLS_TABLE);

    if (!id) {
      return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (body.status !== undefined) patch.status = body.status;
    if (body.disposition !== undefined) patch.disposition = body.disposition;
    if (body.notes !== undefined) patch.notes = body.notes;
    if (body.duration_seconds !== undefined) patch.duration_seconds = body.duration_seconds;
    if (body.ended_at !== undefined) patch.ended_at = body.ended_at;

    const { data, error } = await updateCallCenterLog(id, patch, table);

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          hint: "Run supabase/call_center_manual_calls.sql in Supabase SQL editor",
        },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, log: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to update call log";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
