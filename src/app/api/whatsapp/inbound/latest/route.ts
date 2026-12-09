import { NextResponse, type NextRequest } from "next/server";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { syncInboundFromGateway } from "@/lib/whatsapp-gateway-inbound";
import {
  lineInReadScope,
  listUnreadWhatsAppConversations,
  readScopeForReader,
  type WhatsAppConversationRow,
} from "@/lib/whatsapp-messages-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { filterPhonesOwnedByAgent } from "@/lib/customer-owners-db";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type InboundPopupMessage = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  conversation_id?: string | null;
  direction?: string;
  status?: string;
  wa_message_id?: string | null;
  source: "conversation" | "message";
};

function mapConversationToInbound(row: WhatsAppConversationRow): InboundPopupMessage | null {
  if (!row.id || !row.customer_phone || !row.last_message_at) return null;

  return {
    id: `conv:${row.id}:${row.last_message_at}`,
    customer_phone: row.customer_phone,
    body: String(row.last_message || "").trim() || "(no text)",
    created_at: row.last_message_at,
    conversation_id: row.id,
    direction: "inbound",
    status: "received",
    source: "conversation",
  };
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    // Only chats on the reader's own line(s), the same rule "mark read" uses: a sales
    // agent is not alerted about (and so can never clear) her customer's SUPPORT chat,
    // and the support team only about the support line.
    const session = readSession(req);
    const scope = readScopeForReader(session?.t, session?.r);
    const since = url.searchParams.get("since") || undefined;
    const skipSync = url.searchParams.get("skip_sync") === "true";
    // brand is accepted for backward compatibility but ownership scoping (below) is
    // what actually isolates each agent's popups.
    void (url.searchParams.get("brand")
      ? normalizeCallCenterBrand(url.searchParams.get("brand"))
      : null);
    // When set, only surface messages from phones OWNED (assigned) by this agent.
    const owner = String(url.searchParams.get("owner") || "").trim().toLowerCase() || null;

    if (!skipSync) {
      await syncInboundFromGateway(since);
    }

    // The popup is driven ONLY by conversations that are still UNREAD. The moment an
    // agent opens a conversation it is marked read (unread_count = 0) and stops
    // surfacing here — so a popup never re-appears for a chat the agent already
    // opened, no matter how many times they re-open their account.
    const conversationResult = await listUnreadWhatsAppConversations({ limit: 50 });

    if (conversationResult.error) {
      return NextResponse.json(
        { ok: false, error: conversationResult.error.message },
        { status: 500 },
      );
    }

    const conversationRows = ((conversationResult.data || []) as WhatsAppConversationRow[]).filter((row) =>
      lineInReadScope(row.instance, scope),
    );

    let messages = conversationRows
      .map((row) => mapConversationToInbound(row))
      .filter((m): m is InboundPopupMessage => Boolean(m))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    // Ownership scoping: an agent only sees popups for numbers assigned to them.
    if (owner) {
      const ownedSet = await filterPhonesOwnedByAgent(
        owner,
        messages.map((m) => m.customer_phone),
      );
      messages = messages.filter((m) =>
        ownedSet.has(normalizeWhatsAppPhone(m.customer_phone) || m.customer_phone),
      );
    }

    return NextResponse.json({
      ok: true,
      messages,
      serverTime: new Date().toISOString(),
      inboundCount: messages.length,
      sources: {
        conversations: conversationRows.length,
      },
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch inbound WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
