import { NextResponse } from "next/server";
import {
  markWhatsAppConversationRead,
  markWhatsAppConversationReadByPhone,
} from "@/lib/whatsapp-messages-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const conversationId = String(body?.conversation_id || body?.id || "").trim();
    const phone = String(body?.phone || "").trim();

    if (!conversationId && !phone) {
      return NextResponse.json(
        { ok: false, error: "conversation_id or phone is required" },
        { status: 400 },
      );
    }

    const { data, error } = conversationId
      ? await markWhatsAppConversationRead(conversationId)
      : await markWhatsAppConversationReadByPhone(phone);

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, conversation: data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to mark conversation read";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
