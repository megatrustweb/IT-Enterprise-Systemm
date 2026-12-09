import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { changeStatus, transferCase, escalate, decideEscalation, openCaseFor, ensureCaseForInbound, type CaseStatus } from "@/lib/support-cases";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/support/cases/action
 *   { phone, action: "status", to: in_progress|no_answer|maintenance|solved, ticket?, reason? }
 *   { phone, action: "transfer", to: <username>, reason }      reason is mandatory
 *   { phone, action: "escalate", reason }
 *   { phone, action: "decide", decision: return|solve|maintenance, note?, ticket? }   manager
 *   { phone, action: "open", name? }   open a case by hand for a customer with none
 */
export async function POST(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  try {
    const b = (await request.json().catch(() => ({}))) as Record<string, string | undefined>;
    const phone = normalizeWhatsAppPhone(String(b.phone || ""));
    if (!phone) return NextResponse.json({ ok: false, error: "رقم العميل مطلوب", error_en: "The customer number is required" }, { status: 400 });
    let c;
    switch (b.action) {
      case "status":
        c = await changeStatus(phone, String(b.to) as CaseStatus, g.actor, { ticket: b.ticket, reason: b.reason });
        break;
      case "transfer":
        c = await transferCase(phone, String(b.to || ""), String(b.reason || ""), g.actor);
        break;
      case "escalate":
        c = await escalate(phone, String(b.reason || ""), g.actor);
        break;
      case "decide":
        c = await decideEscalation(phone, b.decision as "return" | "solve" | "maintenance", g.actor, { note: b.note, ticket: b.ticket });
        break;
      case "open":
        c = (await openCaseFor(phone)) || (await ensureCaseForInbound(phone, b.name || null));
        break;
      default:
        return NextResponse.json({ ok: false, error: "إجراء غير معروف", error_en: "Unknown action" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, case: c });
  } catch (err) {
    return supportFail(err);
  }
}
