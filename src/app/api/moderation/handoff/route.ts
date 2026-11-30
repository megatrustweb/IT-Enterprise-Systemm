import { NextRequest, NextResponse } from "next/server";
import { handoffToSupport } from "@/lib/support-handoff";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST { phone, name?, reason? } — manual handoff of a customer from
 * moderation/sales to Technical Support: opens their Odoo ticket, moves the
 * conversation to the support agent, and closes their moderation opportunity.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { phone?: string; name?: string; reason?: string };
    const phone = normalizeWhatsAppPhone(String(body.phone || "")) || String(body.phone || "").replace(/\D/g, "");
    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });

    const ticket = await handoffToSupport({
      phone,
      name: String(body.name || "").trim() || null,
      message: String(body.reason || "").trim() || null,
      sentBy: (() => {
        const s = readSession(request);
        return s?.u ? { username: String(s.u).toLowerCase(), name: s.n || null } : null;
      })(),
    });

    return NextResponse.json({ ok: true, phone, ticketNumber: ticket.number ?? null, ticketCreated: ticket.created });
  } catch (error) {
    const message = error instanceof Error ? error.message : "handoff failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
