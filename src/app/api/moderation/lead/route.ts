import { NextRequest, NextResponse } from "next/server";
import { seedAssignedLeadIntoWhatsApp } from "@/lib/customer-owners-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { createCrmDbRecord } from "@/lib/suitecrm-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/moderation/lead  { phone, name, agentUsername }
 * The moderation manager creates a lead and assigns it to a moderator: it seeds the
 * conversation into that moderator's inbox (so they can start chatting) and creates a
 * CRM lead record (best-effort — assigned to the moderator if they're mapped in CRM).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { phone?: string; name?: string; agentUsername?: string };
    const phone = normalizeWhatsAppPhone(String(body.phone || ""));
    const name = String(body.name || "").trim();
    const agentUsername = String(body.agentUsername || "").trim().toLowerCase();

    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });
    if (!agentUsername) return NextResponse.json({ ok: false, error: "agentUsername is required" }, { status: 400 });

    const { data: agent } = await getAgentByUsername(agentUsername);
    if (!agent) return NextResponse.json({ ok: false, error: `Moderator "${agentUsername}" not found` }, { status: 404 });

    // 1) Put it in the moderator's inbox (owner + conversation).
    await seedAssignedLeadIntoWhatsApp({ phone, name, agentUsername });

    // 2) Best-effort CRM lead assigned to the moderator (needs their SuiteCRM id).
    let crmCreated = false;
    if (agent.suitecrm_user_id) {
      try {
        await createCrmDbRecord(
          "leads",
          {
            name: name || phone,
            phone_mobile: phone,
            lead_source: "Moderation",
            status: "New",
            description: `Moderation lead assigned to ${agent.display_name}`,
          },
          { assignedUserId: agent.suitecrm_user_id },
        );
        crmCreated = true;
      } catch {
        /* CRM optional — the inbox lead already exists */
      }
    }

    return NextResponse.json({ ok: true, phone, owner: agent.username, crmCreated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "lead create failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
