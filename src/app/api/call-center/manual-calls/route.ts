import { NextRequest, NextResponse } from "next/server";
import {
  countCallCenterLogsForDay,
  EGYPT_CALLS_TABLE,
  getCallCenterTable,
  insertCallCenterLog,
  listCallCenterLogs,
} from "@/lib/call-center-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { ensureOdooLeadForCall } from "@/lib/odoo";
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
    // any agent's. Before this, agent_username came from the query so any agent
    // could read a colleague's calls (BOLA).
    if (!canManageCallCenter(session)) agentUsername = String(session.u);
    const date = url.searchParams.get("date")?.trim();
    const search = url.searchParams.get("search")?.replace(/\D/g, "") || "";
    const table = getCallCenterTable(url.searchParams.get("table") || EGYPT_CALLS_TABLE);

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
        table,
      });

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

      return NextResponse.json({ ok: true, count: count ?? 0 });
    }

    const range = date ? getDateRange(date) : undefined;
    const { data, error } = await listCallCenterLogs({
      agentUsername,
      searchDigits: search || undefined,
      dateStart: range?.start,
      dateEnd: range?.end,
      table,
    });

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

    return NextResponse.json({ ok: true, logs: data ?? [] });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load call logs";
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
    const table = getCallCenterTable(body?.table || EGYPT_CALLS_TABLE);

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

    const { data, error } = await insertCallCenterLog(
      {
        agent_username: actorUsername,
        agent_display_name: body.agent_display_name ?? null,
        agent_extension: body.agent_extension ?? null,
        phone_number: String(body.phone_number),
        routed_number: String(body.routed_number),
        status: body.status ?? "Dialed",
        notes: body.notes ?? null,
        started_at: body.started_at,
      },
      table,
    );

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

    // Every call-center brand: mirror the called number into an Odoo lead on the
    // agent's team, attributed to them (create on first call, bump the attempt
    // counter + add a call note after). Fire-and-forget so it adds ZERO latency to
    // the agent's logging and can never break it.
    void (async () => {
      try {
        const { data: agent } = await getAgentByUsername(actorUsername);
        if (!agent) return;
        const status = String(body.status ?? "Dialed");
        await ensureOdooLeadForCall({
          phone: String(body.phone_number),
          customerName: body.customer_name ?? null,
          brand: agent.brand ?? null,
          agentEmail: agent.email ?? null,
          agentName: agent.display_name ?? null,
          direction: status === "Inbound" ? "in" : "out",
          disposition: body.disposition ?? null,
          notes: body.notes ?? null,
        });
      } catch {
        /* best-effort — a CRM hiccup must never affect call logging */
      }
    })();

    return NextResponse.json({ ok: true, log: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to save call log";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
