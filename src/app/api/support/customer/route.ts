import { NextResponse, type NextRequest } from "next/server";
import { supportGuard, supportFail } from "@/lib/support-api";
import { customerHistory } from "@/lib/support-reports";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/support/customer?phone= — one customer's whole support history (task 22). */
export async function GET(request: NextRequest) {
  const g = supportGuard(request);
  if (g.res) return g.res;
  const phone = normalizeWhatsAppPhone(request.nextUrl.searchParams.get("phone") || "");
  if (!phone) return NextResponse.json({ ok: false, error: "رقم العميل مطلوب", error_en: "The customer number is required" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, history: await customerHistory(phone) });
  } catch (err) {
    return supportFail(err);
  }
}
