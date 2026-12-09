import { NextRequest, NextResponse } from "next/server";
import {
  BIRDIE_CALLS_TABLE,
  countCallCenterLogsForDay,
  insertCallCenterLog,
  listCallCenterLogs,
  validateCallCenterStatus,
} from "@/lib/call-center-db";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getDateRange(dateValue: string) {
  const start = new Date(`${dateValue}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function GET(req: NextRequest) {
  try {
    const session = readSession(req);
    if (!session?.u) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
    const url = new URL(req.url);
    let agentUsername = url.searchParams.get("agent_username")?.trim();
    // A plain agent may read ONLY their own call log; a manager/admin may read
    // any agent's. Before this, the agent_username came straight from the query
    // so any signed-in agent could read a colleague's calls (BOLA).
    if (!canManageCallCenter(session)) agentUsername = String(session.u);
    const date = url.searchParams.get("date")?.trim();
    const search = url.searchParams.get("search")?.replace(/\D/g, "") || "";

    if (!agentUsername) {
      return NextResponse.json({ ok: false, error: "agent_username is required" }, { status: 400 });
    }

    const countOnly = url.searchParams.get("count_only") === "true";

    if (countOnly) {
      if (!date) {
        return NextResponse.json({ ok: false, error: "date is required for count_only" }, { status: 400 });
      }
      const range = getDateRange(date);
      const { count, error } = await countCallCenterLogsForDay({
        agentUsername,
        dateStart: range.start,
        dateEnd: range.end,
        table: BIRDIE_CALLS_TABLE,
      });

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

      return NextResponse.json({ ok: true, count: count ?? 0 });
    }

    const range = date ? getDateRange(date) : undefined;
    const { data, error } = await listCallCenterLogs({
      agentUsername,
      searchDigits: search || undefined,
      dateStart: range?.start,
      dateEnd: range?.end,
      table: BIRDIE_CALLS_TABLE,
    });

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

    return NextResponse.json({ ok: true, logs: data ?? [] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load Birdie call logs";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = readSession(req);
    if (!session?.u) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
    const body = await req.json();

    // A plain agent may log ONLY under their own name; a manager/admin may log
    // for any agent. Before this, agent_username came from the body so any agent
    // could forge a call log attributed to a colleague (KPI/commission tampering).
    const actorUsername = canManageCallCenter(session)
      ? String(body?.agent_username || "")
      : String(session.u);

    if (!actorUsername || !body?.phone_number || !body?.routed_number) {
      return NextResponse.json(
        { ok: false, error: "agent_username, phone_number, and routed_number are required" },
        { status: 400 },
      );
    }

    const statusCheck = validateCallCenterStatus(body.status);
    if (!statusCheck.valid) {
      return NextResponse.json({ ok: false, error: statusCheck.error }, { status: 400 });
    }

    const durationSeconds =
      body.duration_seconds === undefined || body.duration_seconds === null
        ? null
        : Number(body.duration_seconds);

    if (durationSeconds !== null && Number.isNaN(durationSeconds)) {
      return NextResponse.json({ ok: false, error: "duration_seconds must be a number" }, { status: 400 });
    }

    const { data, error } = await insertCallCenterLog(
      {
        agent_username: actorUsername,
        agent_display_name: body.agent_display_name ?? null,
        agent_extension: body.agent_extension ?? null,
        phone_number: String(body.phone_number),
        routed_number: String(body.routed_number),
        status: statusCheck.value,
        disposition: body.disposition ?? null,
        notes: body.notes ?? null,
        duration_seconds: durationSeconds,
        started_at: body.started_at,
        ended_at: body.ended_at ?? null,
      },
      BIRDIE_CALLS_TABLE,
    );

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

    return NextResponse.json({ ok: true, log: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to save Birdie call log";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
