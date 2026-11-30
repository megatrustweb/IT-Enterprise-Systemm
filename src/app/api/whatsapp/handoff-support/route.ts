import { NextRequest, NextResponse } from "next/server";
import { readSession, isReadOnlyMonitor } from "@/lib/session";
import { handoffToSupport } from "@/lib/support-handoff";
import { sendSupportText } from "@/lib/whatsapp-support-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/handoff-support  { phone, name?, message? }
 * A call-center agent manually hands a WhatsApp customer over to Technical
 * Support: opens/reuses a support ticket and moves the chat to the support line,
 * then acknowledges the customer. The customer is not affected beyond being told
 * they were routed to support.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  // The campaign monitor watches; it does not move a customer between departments.
  // The hot flag and the lead status already refuse them — this was the one action
  // in the same row that did not.
  if (isReadOnlyMonitor(session)) {
    return NextResponse.json({ ok: false, error: "read_only", message: "للعرض فقط." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as { phone?: string; name?: string; message?: string } | null;
  const phone = String(body?.phone || "").replace(/\D/g, "");
  if (!phone) return NextResponse.json({ ok: false, error: "phone required" }, { status: 400 });

  const res = await handoffToSupport({
    phone,
    name: body?.name || null,
    message: body?.message || "تحويل من الكول سنتر إلى الدعم الفني",
    sentBy: { username: String(session.u).toLowerCase(), name: session.n || null },
  }).catch(() => null);

  // Success = the chat moved to support. The Odoo ticket is a bonus: when Odoo is down
  // the customer still gets the acknowledgement (without a number) and the agent is
  // not told "failed" for a transfer that actually happened.
  if (res?.moved || res?.created || res?.ticketId) {
    void sendSupportText(
      phone,
      `تم تحويلك لإدارة الدعم الفني 🛠️${res.number ? ` — تذكرتك رقم ${res.number}` : ""}.\n` +
        `فريق الدعم هيرد عليك في أقرب وقت. شكراً لتواصلك 🌹`,
      { agentId: "support-bot" },
    ).catch(() => null);
    return NextResponse.json({ ok: true, ticketNumber: res.number ?? null });
  }
  return NextResponse.json({ ok: false, error: "handoff_failed", message: "تعذّر التحويل للدعم" }, { status: 200 });
}
