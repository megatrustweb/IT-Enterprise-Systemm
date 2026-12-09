import { NextRequest, NextResponse } from "next/server";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";
import { isOdooConfigured, odooLeadsForTeam, createOdooLead, teamForBrand } from "@/lib/odoo";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Resolve the Odoo sales-team id for an agent from their brand. */
async function teamIdForAgent(username: string): Promise<number | null> {
  const { data: agent } = await getAgentByUsername(String(username || "").trim().toLowerCase());
  return teamForBrand(agent?.brand ?? null);
}

/**
 * GET /api/crm/leads — leads for the agent's sales team (or all with ?all=true).
 * Backed by Odoo (was SuiteCRM). Shape is kept identical so the Agent Leads panel
 * keeps working unchanged.
 */
export async function GET(request: NextRequest) {
  const startedAt = Date.now();
  // Identity is the signed session, never the client-sent x-ops-username header.
  const session = readSession(request);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized", leads: [], records: [] }, { status: 401 });

  const sp = request.nextUrl.searchParams;
  const limit = Math.min(Math.max(Number(sp.get("limit") ?? 50), 1), 2000);
  // Only a manager/admin may pull the whole leads pool or view another agent's
  // team; a normal agent is pinned to their own username.
  const isManager = canManageCallCenter(session);
  const showAll = isManager && sp.get("all") === "true";
  const agentUsername = isManager ? sp.get("agent") || String(session.u) : String(session.u);

  try {
    if (!isOdooConfigured()) {
      return NextResponse.json({ ok: true, count: 0, leads: [], records: [], meta: { source: "odoo-not-configured" } });
    }
    const teamId = showAll ? null : await teamIdForAgent(agentUsername);
    const leads = await odooLeadsForTeam({ teamId, all: showAll, limit });
    return NextResponse.json({
      ok: true,
      count: leads.length,
      leads,
      records: [],
      meta: { source: "odoo", teamId, limit },
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Odoo leads fetch failed";
    console.error("[API /api/crm/leads]", message);
    return NextResponse.json(
      { ok: false, error: "ODOO_LEADS_FETCH_FAILED", message, leads: [], records: [], durationMs: Date.now() - startedAt },
      { status: 502 },
    );
  }
}

/** POST /api/crm/leads — create a lead in Odoo, assigned to the agent's team. */
export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  try {
    const session = readSession(request);
    if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    const opsUsername = String(session.u);
    const body = (await request.json()) as { attributes?: Record<string, unknown> };
    const attrs = body.attributes || {};
    const name = String(attrs.name || `${attrs.first_name || ""} ${attrs.last_name || ""}`.trim() || "Lead");
    const phone = String(attrs.phone_mobile || attrs.phone || attrs.phone_work || "");
    const teamId = await teamIdForAgent(opsUsername);

    const id = await createOdooLead({ name, phone, teamId, description: String(attrs.description || "") });

    // Surface the new lead in the agent's WhatsApp inbox (unchanged behaviour).
    await seedAssignedLeadIntoWhatsApp({ phone, name, agentUsername: opsUsername }).catch(() => null);

    return NextResponse.json({ ok: true, record: { id }, durationMs: Date.now() - startedAt });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Odoo lead create failed";
    console.error("[API /api/crm/leads POST]", message);
    return NextResponse.json({ ok: false, message, durationMs: Date.now() - startedAt }, { status: 502 });
  }
}
