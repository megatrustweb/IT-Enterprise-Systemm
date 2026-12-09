import { NextRequest, NextResponse } from "next/server";
import { originateClickToCall } from "@/lib/asterisk-ami";
import { readSession, isReadOnlyMonitor, isAdmin, canManageCallCenter } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ClickToCallRequestBody = {
  agentExtension?: string;
  customerPhone?: string;
  callerId?: string;
};

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  // Per-route authorization on top of the middleware floor. Before this, ANY
  // signed-in account — including a read-only campaign monitor — could POST an
  // arbitrary agentExtension + customerPhone + callerId and make the PBX originate
  // a call from someone else's extension with a spoofed caller ID (toll fraud /
  // harassment). A normal agent may originate ONLY from their own registered
  // extension and may not override the caller ID; a manager/admin is unrestricted.
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json(
      { ok: false, error: "forbidden", message: "وضع المتابعة فقط — مينفعش تبدأ مكالمات." },
      { status: 403 },
    );
  }
  const privileged = isAdmin(session) || canManageCallCenter(session);

  try {
    const body = (await request.json()) as ClickToCallRequestBody;
    let agentExtension = String(body.agentExtension ?? "").trim();
    const customerPhone = String(body.customerPhone ?? "").trim();
    let callerId = body.callerId;

    // A non-privileged caller is pinned to their own extension and cannot spoof
    // the caller ID, whatever the request body claims.
    if (!privileged) {
      const { data: agent } = await getAgentByUsername(String(session.u));
      const own = String(agent?.sip_extension ?? "").trim();
      if (!own) {
        return NextResponse.json(
          { ok: false, error: "NO_EXTENSION", message: "مفيش تحويلة مسجّلة لحسابك." },
          { status: 403 },
        );
      }
      agentExtension = own;
      callerId = undefined;
    }

    if (!agentExtension || !customerPhone) {
      return NextResponse.json(
        {
          ok: false,
          error: "MISSING_REQUIRED_FIELDS",
          message: "agentExtension and customerPhone are required.",
        },
        { status: 400 },
      );
    }

    const call = await originateClickToCall({
      agentExtension,
      customerPhone,
      callerId,
    });

    return NextResponse.json({
      ok: true,
      status: "QUEUED",
      call,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown AMI click-to-call error";
    console.error("[API /api/voip/click2call]", message);

    return NextResponse.json(
      {
        ok: false,
        error: "CLICK_TO_CALL_FAILED",
        message,
        durationMs: Date.now() - startedAt,
      },
      { status: 502 },
    );
  }
}
