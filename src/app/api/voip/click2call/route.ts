import { NextRequest, NextResponse } from "next/server";
import { originateClickToCall } from "@/lib/asterisk-ami";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ClickToCallRequestBody = {
  agentExtension?: string;
  customerPhone?: string;
  callerId?: string;
};

export async function POST(request: NextRequest) {
  const startedAt = Date.now();

  try {
    const body = (await request.json()) as ClickToCallRequestBody;
    const agentExtension = String(body.agentExtension ?? "").trim();
    const customerPhone = String(body.customerPhone ?? "").trim();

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
      callerId: body.callerId,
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
