import { NextResponse, type NextRequest } from "next/server";
import {
  markWhatsAppConversationRead,
  markWhatsAppConversationReadByPhone,
  readScopeForReader,
} from "@/lib/whatsapp-messages-db";
import { readSession, isReadOnlyMonitor } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = readSession(req);
    // A read-only campaign monitor only watches: opening a chat must not clear the
    // badge the agent working it relies on (mark-read already refuses the same way).
    if (isReadOnlyMonitor(session)) return NextResponse.json({ ok: true, skipped: "read_only" });

    const body = await req.json().catch(() => null);
    const conversationId = String(body?.conversation_id || body?.id || "").trim();
    const phone = String(body?.phone || "").trim();

    if (!conversationId && !phone) {
      return NextResponse.json(
        { ok: false, error: "conversation_id or phone is required" },
        { status: 400 },
      );
    }

    // By phone, only the reader's own line(s): the same customer's support chat
    // and sales chat no longer clear each other.
    const { data, error } = conversationId
      ? await markWhatsAppConversationRead(conversationId)
      : await markWhatsAppConversationReadByPhone(phone, readScopeForReader(session?.t, session?.r));

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, conversation: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to mark conversation read";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
