import { NextRequest, NextResponse } from "next/server";
import { resolveCallCenterAgentProfile } from "@/lib/call-center-agents";
import { originateClickToCall } from "@/lib/asterisk-ami";
import { readSession, isReadOnlyMonitor } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type OriginatePayload = {
  leadId?: string;
  leadName?: string;
  leadPhone?: string;
  agentExtension?: string;
};

const pbxDialPlan = {
  server: "188.40.242.103",
  amiPort: 5038,
  protocol: "IAX",
  channelTech: "IAX2",
  extension: "10012",
} as const;

function formatCrmPhoneForIax(rawPhone: string) {
  const digitsOnly = rawPhone.replace(/\D/g, "");
  const localSaudiNumber = digitsOnly.startsWith("0") ? digitsOnly.slice(1) : digitsOnly;

  if (!localSaudiNumber.startsWith("5")) {
    throw new Error("CRM phone number must resolve to a Saudi mobile number starting with 5.");
  }

  return `2000${localSaudiNumber}`;
}

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  // Per-route authorization on top of the middleware floor. Before this, ANY
  // signed-in account — including a read-only campaign monitor — could POST a
  // leadPhone and make the PBX dial it from the shared extension, with identity
  // taken from forgeable x-* headers. Now a valid signed session is required,
  // read-only monitors are blocked, and attribution comes from the session only.
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, message: "unauthorized" }, { status: 401 });
  }
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json(
      { ok: false, message: "وضع المتابعة فقط — مينفعش تبدأ مكالمات." },
      { status: 403 },
    );
  }

  try {
    const body = (await request.json()) as OriginatePayload;
    // Identity for attribution comes from the signed session, never client headers.
    const agentProfile = resolveCallCenterAgentProfile({
      username: session.u,
      suiteCrmUserId: null,
      extension: null,
    });
    const agentExtension = pbxDialPlan.extension;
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

    const formattedNumber = formatCrmPhoneForIax(leadPhone);
    const iaxDialPayload = {
      server: pbxDialPlan.server,
      port: 4569,
      protocol: pbxDialPlan.protocol,
      extension: agentExtension,
      formattedNumber,
    };

    if (!iaxDialPayload.extension) {
      return NextResponse.json(
        {
          ok: false,
          message: "Agent extension is not mapped for this session.",
          durationMs: Date.now() - startedAt,
        },
        { status: 403 },
      );
    }

    // Log metadata only — never the dialed number or the lead's name (PII in prod logs).
    console.log("Initiating IAX outbound CRM dial:", {
      extension: iaxDialPayload.extension,
      protocol: iaxDialPayload.protocol,
      agentUsername: agentProfile.username,
      leadId: body.leadId,
      pbxHost: pbxDialPlan.server,
      amiPort: pbxDialPlan.amiPort,
    });

    const call = await originateClickToCall({
      agentExtension,
      agentTech: pbxDialPlan.channelTech,
      customerPhone: formattedNumber,
      callerId: `MegaMatrix CRM <${agentExtension}>`,
    });

    return NextResponse.json({
      ok: true,
      message: "PBX call queued successfully",
      call: {
        leadId: body.leadId || null,
        leadName,
        agentExtension,
        pbxHost: pbxDialPlan.server,
        protocol: pbxDialPlan.protocol,
        actionId: call.actionId,
        channel: call.channel,
        response: call.response,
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
