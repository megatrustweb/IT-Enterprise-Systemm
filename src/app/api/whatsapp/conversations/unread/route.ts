import { NextResponse, type NextRequest } from "next/server";
import { readSession, canReadSupport, isReadOnlyMonitor } from "@/lib/session";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";
import { markWhatsAppConversationUnread } from "@/lib/whatsapp-messages-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/conversations/unread  { phone }
 *
 * Technical Support only: put a chat back to "unread" in the system, so it waits
 * in the Unread tab for later. Nothing goes to WhatsApp — the customer sees no
 * change. Opening the chat marks it read again exactly as before.
 */
export async function POST(req: NextRequest) {
  try {
    const session = readSession(req);
    if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    if (isReadOnlyMonitor(session) || !canReadSupport(session)) {
      return NextResponse.json({ ok: false, error: "الخاصية دي للدعم الفني بس" }, { status: 403 });
    }
    const body = await req.json().catch(() => null);
    const phone = String(body?.phone || "").trim();
    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });

    const { data, error } = await markWhatsAppConversationUnread(phone, SUPPORT_INSTANCE);
    if (error) {
      const notFound = error.message === "conversation not found";
      return NextResponse.json({ ok: false, error: notFound ? "المحادثة مش موجودة على خط الدعم" : error.message }, { status: notFound ? 404 : 500 });
    }
    return NextResponse.json({ ok: true, conversation: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "mark unread failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
