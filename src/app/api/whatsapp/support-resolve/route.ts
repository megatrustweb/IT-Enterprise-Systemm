import { NextRequest, NextResponse } from "next/server";
import { readSession, canReadSupport } from "@/lib/session";
import { resolveSupportCase } from "@/lib/support-handoff";
import { actorFrom, closeAfterResolve } from "@/lib/support-cases";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/support-resolve  { phone }
 * Support is done with this ticket — hand the customer BACK to whichever
 * sales/moderation agent owned them before the handoff (recorded at the time
 * support took over; see /lib/support-handoff). Support-team or admin only.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canReadSupport(session)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as { phone?: string } | null;
  const phone = String(body?.phone || "").replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  const res = await resolveSupportCase(phone);
  if (!res.ok) {
    const message =
      res.reason === "no_previous_owner"
        ? "مفيش إيجنت مبيعات أصلي مسجل للمحادثة دي — محولة من قبل الميزة دي أو معندهاش مالك سابق."
        : "تعذّر إرجاع المحادثة.";
    return NextResponse.json({ ok: false, error: message, reason: res.reason }, { status: 200 });
  }
  // MC-SUP-01: the case closes with it, so the Solved tab and the reports agree.
  await closeAfterResolve(phone, actorFrom(session!), res.owner ?? null).catch(() => null);
  return NextResponse.json({ ok: true, owner: res.owner });
}
