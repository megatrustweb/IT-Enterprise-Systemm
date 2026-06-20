import { NextRequest, NextResponse } from "next/server";
import { resolveCallCenterAgentProfile } from "@/lib/call-center-agents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type OriginatePayload = {
  leadId?: string;
  leadName?: string;
  leadPhone?: string;
  agentExtension?: string;
};

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const body = (await request.json()) as OriginatePayload;
    const agentProfile = resolveCallCenterAgentProfile({
      username: request.headers.get("x-ops-username"),
      suiteCrmUserId: request.headers.get("x-suitecrm-user-id"),
      extension: request.headers.get("x-agent-extension"),
    });
    const agentExtension = String(body.agentExtension || agentProfile.extension).trim();
    const leadPhone = String(body.leadPhone || "").trim();
    const leadName = String(body.leadName || "SuiteCRM Lead").trim();

    if (!leadPhone) {
      return NextResponse.json(
        {
          ok: false,
          message: "Lead phone is required before initiating a PBX call.",
          durationMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    if (!agentExtension) {
      return NextResponse.json(
        {
          ok: false,
          message: "Agent extension is not mapped for this session.",
          durationMs: Date.now() - startedAt,
        },
        { status: 403 },
      );
    }

    console.log(
      `Initiating Cloud PBX call from extension ${agentExtension || "unmapped"} to Saudi mobile:`,
      leadPhone,
      {
        agentExtension,
        agentUsername: agentProfile.username,
        suiteCrmUserId: agentProfile.suiteCrmUserId,
        leadId: body.leadId,
        leadName,
        pbxHost: "188.40.242.103",
        mode: "placeholder-pending-pbx-activation",
      },
    );

    /*
      Ready AMI hook for the next PBX activation stage:
      - Host: 188.40.242.103
      - Agent extension: resolved dynamically from the active agent profile
      - Originate flow: ring agent first, then bridge to leadPhone.
      Network socket execution is intentionally disabled until final PBX configs are approved.
    */

    return NextResponse.json({
      ok: true,
      message: "CRM event bound. Call pending PBX activation",
      call: {
        leadId: body.leadId || null,
        leadName,
        leadPhone,
        agentExtension,
        pbxHost: "188.40.242.103",
      },
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown originate error";
    console.error("[API /api/crm/call/originate]", message);

    return NextResponse.json(
      {
        ok: false,
        message,
        durationMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
