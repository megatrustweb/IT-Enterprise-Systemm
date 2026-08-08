import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { transferCallToSupport } from "@/lib/call-transfer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/calls/transfer-to-support
 * The signed-in call-center agent hands their LIVE call over to Technical
 * Support: the customer is blind-transferred to the support ring group and the
 * agent drops out. Works for inbound and outbound calls; the customer stays on.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!session?.u) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { extension?: string } | null;
  let ext = String(body?.extension || "").replace(/\D/g, "");
  if (!ext) {
    const { data: agent } = await getAgentByUsername(session.u);
    ext = String(agent?.sip_extension || "").replace(/\D/g, "");
  }
  if (!ext) return NextResponse.json({ ok: false, error: "no_extension" }, { status: 400 });

  const result = await transferCallToSupport(ext);
  if (!result.ok) {
    const human = result.error === "no_active_call" ? "لا توجد مكالمة جارية لتحويلها" : "تعذّر التحويل للدعم";
    return NextResponse.json({ ok: false, error: result.error, message: human }, { status: 200 });
  }
  return NextResponse.json({ ok: true, target: result.target });
}
