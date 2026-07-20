import { NextRequest, NextResponse } from "next/server";
import {
  createCrmDbRecord,
  fetchCrmDbModule,
  resolveSuiteCrmAssignedUserId,
  resolveSuiteCrmAssignedUserIds,
} from "@/lib/suitecrm-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  const searchParams = request.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(searchParams.get("limit") ?? 50), 1), 2000);
  // Admin CRM hub passes all=true to see every lead (unscoped). Agents stay scoped.
  const showAll = searchParams.get("all") === "true";
  const sessionUsername = request.headers.get("x-ops-username") || searchParams.get("agent") || "m_5000";
  const explicitSuiteCrmUserId = request.headers.get("x-suitecrm-user-id") || searchParams.get("suiteCrmUserId");
  let assignedUserId = resolveSuiteCrmAssignedUserId(
    sessionUsername,
    explicitSuiteCrmUserId,
  );
  let assignedUserIds = resolveSuiteCrmAssignedUserIds(
    sessionUsername,
    explicitSuiteCrmUserId,
  );

  try {
    // Any agent (incl. newly added ones) — resolve their SuiteCRM id from the DB
    // when the static registry doesn't map them.
    if (!showAll && !assignedUserIds.length) {
      const { data: agent } = await getAgentByUsername(
        String(sessionUsername).trim().toLowerCase(),
      );
      if (agent?.suitecrm_user_id) {
        assignedUserId = agent.suitecrm_user_id;
        assignedUserIds = [agent.suitecrm_user_id, ...(agent.suitecrm_aliases || [])].filter(Boolean);
      }
    }

    if (!showAll && !assignedUserIds.length) {
      return NextResponse.json(
        {
          ok: false,
          error: "CRM_AGENT_PROFILE_NOT_MAPPED",
          message: "No SuiteCRM assigned_user_id is mapped for this active agent session.",
          leads: [],
          records: [],
          durationMs: Date.now() - startedAt,
        },
        { status: 403 },
      );
    }

    const result = showAll
      ? await fetchCrmDbModule("leads", limit, {})
      : await fetchCrmDbModule("leads", limit, { assignedUserId, assignedUserIds });
    const leads = result.records.map((record) => {
      const attrs = record.attributes;
      const firstName = String(attrs.first_name || "");
      const lastName = String(attrs.last_name || "");
      const name = String(attrs.name || `${firstName} ${lastName}`.trim() || "SuiteCRM Lead");
      const phone = String(
        attrs.phone_mobile ||
          attrs.phone_work ||
          attrs.phone_home ||
          attrs.phone_other ||
          attrs.phone ||
          "",
      );
      const description = String(attrs.description || "");

      return {
        id: record.id,
        name,
        phone,
        phoneMobile: phone,
        phoneWork: String(attrs.phone_work || ""),
        phoneHome: String(attrs.phone_home || ""),
        phoneOther: String(attrs.phone_other || ""),
        city: String(attrs.primary_address_city || attrs.city || "Riyadh"),
        status: String(attrs.status || "New"),
        description,
        notes: description,
        raw: record.raw,
      };
    });

    return NextResponse.json({
      ok: true,
      count: leads.length,
      records: result.records,
      leads,
      meta: {
        source: "suitecrm-mariadb-direct",
        table: "leads",
        assignedUserId,
        assignedUserIds,
        limit,
      },
      links: null,
      fetchedAt: result.fetchedAt,
      tokenExpiresAt: null,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown SuiteCRM DB error";
    console.error("[API /api/crm/leads]", message);

    return NextResponse.json(
      {
        ok: false,
        error: "SUITECRM_DB_LEADS_FETCH_FAILED",
        message,
        leads: [],
        records: [],
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const opsUsername = request.headers.get("x-ops-username") || "m_5000";
    const assignedUserId = resolveSuiteCrmAssignedUserId(
      opsUsername,
      request.headers.get("x-suitecrm-user-id"),
    );
    if (!assignedUserId) {
      return NextResponse.json(
        {
          ok: false,
          message: "No SuiteCRM assigned_user_id is mapped for this active agent session.",
          durationMs: Date.now() - startedAt,
        },
        { status: 403 },
      );
    }

    const body = (await request.json()) as { attributes?: Record<string, unknown> };
    const record = await createCrmDbRecord("leads", body.attributes || {}, { assignedUserId });

    // Surface the new lead in the assigned agent's WhatsApp inbox.
    await seedAssignedLeadIntoWhatsApp({
      phone: String(record.attributes?.phone || ""),
      name: String(record.attributes?.name || ""),
      agentUsername: opsUsername,
    });

    return NextResponse.json({
      ok: true,
      record,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown CRM lead create error";
    console.error("[API /api/crm/leads POST]", message);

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
