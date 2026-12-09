import { NextResponse, type NextRequest } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { BIRDIE_CALLS_TABLE, updateCallCenterLog } from "@/lib/call-center-db";
import { logOdooSupportCall } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = readSession(req);
    if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const { id } = await params;
    const body = await req.json();

    if (!id) {
      return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (body.status !== undefined) patch.status = body.status;
    if (body.disposition !== undefined) patch.disposition = body.disposition;
    if (body.notes !== undefined) patch.notes = body.notes;
    if (body.duration_seconds !== undefined) patch.duration_seconds = body.duration_seconds;
    if (body.ended_at !== undefined) patch.ended_at = body.ended_at;

    // A manager may finalize any agent's log; an agent only their own rows.
    const ownerScope = canManageCallCenter(session) ? undefined : String(session.u);
    const { data, error } = await updateCallCenterLog(id, patch, BIRDIE_CALLS_TABLE, ownerScope);

    if (error) {
      return NextResponse.json(
        {
          ok: false,
          error: error.message,
          hint: "Run supabase/call_center_birdie_ksa_calls.sql in Supabase SQL editor",
        },
        { status: 500 },
      );
    }
    // No row matched the id (and, for an agent, the owner filter): not theirs.
    if (!data) {
      return NextResponse.json({ ok: false, error: "forbidden", message: "السجل ده مش بتاعك." }, { status: 403 });
    }

    // When the call is finalized (duration set), mirror it onto the customer's
    // open support ticket in Odoo — logs only if they have one (support case).
    if (data && body.duration_seconds !== undefined) {
      const row = data as { phone_number?: string; status?: string; duration_seconds?: number; agent_display_name?: string };
      void logOdooSupportCall({
        phone: row.phone_number || "",
        direction: String(row.status || "").toLowerCase() === "inbound" ? "inbound" : "outbound",
        durationSeconds: row.duration_seconds ?? Number(body.duration_seconds) ?? 0,
        agentName: row.agent_display_name || null,
      });
    }

    return NextResponse.json({ ok: true, log: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to update Birdie call log";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
