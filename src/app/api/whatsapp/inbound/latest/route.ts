import { NextResponse } from "next/server";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import { syncInboundFromGateway } from "@/lib/whatsapp-gateway-inbound";
import {
  listRecentInboundMessages,
  listRecentOutboundForLidMap,
  listUnreadWhatsAppConversations,
  type WhatsAppConversationRow,
} from "@/lib/whatsapp-messages-db";
import {
  loadLidToPhoneMap,
} from "@/lib/whatsapp-lid-mapping";
import {
  buildLidToPhoneMap,
  looksLikeRealWhatsAppPhone,
  normalizeWhatsAppPhone,
  type WhatsAppMessageRow,
} from "@/lib/whatsappPhoneUtils";
import { filterPhonesOwnedByAgent } from "@/lib/customer-owners-db";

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

function resolveInboundPhone(
  message: WhatsAppMessageRow,
  lidToPhone: Record<string, string>,
  conversationByLid: Record<string, string>,
) {
  const raw = String(message.customer_phone || "").replace(/\D/g, "");
  if (!raw) return message.customer_phone;

  const normalized = normalizeWhatsAppPhone(raw);
  if (looksLikeRealWhatsAppPhone(normalized)) {
    return normalized;
  }

  if (lidToPhone[raw]) {
    return lidToPhone[raw];
  }

  return message.customer_phone;
}

function resolveInboundConversationId(
  message: WhatsAppMessageRow,
  conversationByLid: Record<string, string>,
) {
  if (message.conversation_id) return message.conversation_id;

  const raw = String(message.customer_phone || "").replace(/\D/g, "");
  if (raw && conversationByLid[raw]) {
    return conversationByLid[raw];
  }

  return null;
}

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

function mergeInboundMessages(
  conversationRows: WhatsAppConversationRow[],
  messageRows: WhatsAppMessageRow[],
  lidToPhone: Record<string, string>,
  conversationByLid: Record<string, string>,
) {
  const merged = new Map<string, InboundPopupMessage>();

  for (const row of conversationRows) {
    const mapped = mapConversationToInbound(row);
    if (mapped) merged.set(mapped.id, mapped);
  }

  for (const row of messageRows) {
    const id = String(row.id || "");
    if (!id) continue;

    const resolvedPhone = resolveInboundPhone(row, lidToPhone, conversationByLid);

    merged.set(id, {
      id,
      customer_phone: resolvedPhone,
      body: String(row.body || "").trim() || "(no text)",
      created_at: row.created_at,
      conversation_id: resolveInboundConversationId(row, conversationByLid),
      direction: row.direction,
      status: row.status ?? undefined,
      wa_message_id: row.wa_message_id ?? null,
      source: "message",
    });
  }

  return [...merged.values()].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const since = url.searchParams.get("since") || undefined;
    const skipSync = url.searchParams.get("skip_sync") === "true";
    const brand = url.searchParams.get("brand")
      ? normalizeCallCenterBrand(url.searchParams.get("brand"))
      : null;
    // When set, only surface messages from phones OWNED (assigned) by this agent.
    const owner = String(url.searchParams.get("owner") || "").trim().toLowerCase() || null;

    if (!skipSync) {
      await syncInboundFromGateway(since);
    }

    const [conversationResult, messageResult] = await Promise.all([
      brand
        ? Promise.resolve({ data: [], error: null })
        : listUnreadWhatsAppConversations({ limit: 50 }),
      listRecentInboundMessages({ since, limit: 50, brand }),
    ]);

    if (conversationResult.error && messageResult.error) {
      return NextResponse.json(
        {
          ok: false,
          error: conversationResult.error.message || messageResult.error.message,
        },
        { status: 500 },
      );
    }

    const conversationRows = (conversationResult.data || []) as WhatsAppConversationRow[];
    const inboundRows = (messageResult.data || []) as WhatsAppMessageRow[];
    const { data: recentOutbound } = await listRecentOutboundForLidMap(500);
    const { map: mappingTable, conversationByLid } = await loadLidToPhoneMap(500);

    const lidToPhone = buildLidToPhoneMap(
      [...inboundRows, ...((recentOutbound || []) as WhatsAppMessageRow[])],
      mappingTable,
    );

    let messages = mergeInboundMessages(
      conversationRows,
      inboundRows,
      lidToPhone,
      conversationByLid,
    );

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
        messages: inboundRows.length,
      },
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Failed to fetch inbound WhatsApp messages";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
