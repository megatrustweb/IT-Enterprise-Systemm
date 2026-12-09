import { NextRequest, NextResponse } from "next/server";
import { seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { createModerationOpportunity, pickLeastLoadedModerator } from "@/lib/odoo";
import { fetchActiveModerators } from "@/lib/moderation";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/moderation/lead  { phone, name, agentUsername }
 * Create a moderation lead. If agentUsername is empty or "auto", the lead is
 * round-robin distributed to the least-loaded moderator. It seeds the chosen
 * moderator's inbox and creates an Odoo opportunity on the Moderation team,
 * assigned to that moderator (so it enters the pipeline + their reports).
 *
 * Assigning a lead to any moderator is a management action (it seeds their inbox
 * and pipeline). Managers/admins only — before this any signed-in agent could
 * inject and route leads.
 */
export async function POST(request: NextRequest) {
  if (!canManageCallCenter(readSession(request))) {
    return NextResponse.json(
      { ok: false, error: "forbidden", message: "توزيع الليدات للإدارة بس." },
      { status: 403 },
    );
  }
  try {
    const body = (await request.json()) as { phone?: string; name?: string; agentUsername?: string };
    const phone = normalizeWhatsAppPhone(String(body.phone || ""));
    const name = String(body.name || "").trim();
    let agentUsername = String(body.agentUsername || "").trim().toLowerCase();

    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });

    // Auto (round-robin): pick the moderator with the fewest open opportunities.
    let auto = false;
    if (!agentUsername || agentUsername === "auto") {
      const mods = await fetchActiveModerators(); // suspended moderators get no new leads
      if (!mods.length) return NextResponse.json({ ok: false, error: "لا يوجد موديريتورون مؤهّلون للتوزيع" }, { status: 400 });
      const uid = await pickLeastLoadedModerator(mods.map((m) => m.odooUid));
      const picked = mods.find((m) => m.odooUid === uid) || mods[0];
      agentUsername = picked.username;
      auto = true;
    }

    const { data: agent } = await getAgentByUsername(agentUsername);
    if (!agent) return NextResponse.json({ ok: false, error: `Moderator "${agentUsername}" not found` }, { status: 404 });

    // 1) Put it in the moderator's inbox (owner + conversation).
    await seedAssignedLeadIntoWhatsApp({ phone, name, agentUsername });

    // 2) Odoo-native opportunity on the Moderation team, assigned to this moderator.
    const oppId = await createModerationOpportunity({
      phone,
      name: name || phone,
      moderatorEmail: agent.email,
      description: `Moderation lead${auto ? " (auto-distributed)" : ""} → ${agent.display_name}`,
    });

    return NextResponse.json({ ok: true, phone, owner: agent.username, assignedTo: agent.display_name, auto, crmCreated: Boolean(oppId), opportunityId: oppId });
  } catch (error) {
    const message = error instanceof Error ? error.message : "lead create failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
