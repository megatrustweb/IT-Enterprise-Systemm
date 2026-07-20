/**
 * WhatsApp Gateway — deploy to /opt/whatsapp-gateway/server.js
 *
 * Fixes inbound LID (@lid) → real phone mapping so agent popup receives replies.
 *
 * Env:
 *   WHATSAPP_GATEWAY_TOKEN
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 *   PORT (default 3020)
 */

require("dotenv").config();

const express = require("express");
const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const { createClient } = require("@supabase/supabase-js");

const PORT = Number(process.env.PORT || 3020);
const GATEWAY_TOKEN = process.env.WHATSAPP_GATEWAY_TOKEN;
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const app = express();
app.use(express.json({ limit: "2mb" }));

let clientReady = false;
let clientState = "initializing";

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: process.env.WAUTH_DATA_PATH || "./.wwebjs_auth" }),
  puppeteer: {
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

function authMiddleware(req, res, next) {
  const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!GATEWAY_TOKEN || bearer !== GATEWAY_TOKEN) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }
  return next();
}

function normalizePhone(input) {
  let digits = String(input || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("01") && digits.length === 11) return `2${digits}`;
  if (digits.startsWith("05") && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith("011") && digits.length === 11) return `20${digits.slice(1)}`;
  return digits;
}

function toChatId(phone) {
  const digits = normalizePhone(phone);
  return `${digits}@c.us`;
}

function extractLidFromSerializedId(serialized) {
  if (!serialized) return null;
  const text = String(serialized);
  const match = text.match(/(\d+)@lid/i);
  return match ? match[1] : null;
}

function collectOutboundLids(sent) {
  const lids = new Set();
  const serialized = sent?.id?._serialized || null;
  const fromSerialized = extractLidFromSerializedId(serialized);
  if (fromSerialized) lids.add(fromSerialized);

  const toLid = lidFromJid(sent?.to);
  if (toLid) lids.add(toLid);

  const fromLid = lidFromJid(sent?.from);
  if (fromLid) lids.add(fromLid);

  if (serialized) {
    for (const match of String(serialized).matchAll(/(\d{10,})@lid/gi)) {
      lids.add(match[1]);
    }
  }

  return [...lids];
}

function lidFromJid(jid) {
  if (!jid || !String(jid).endsWith("@lid")) return null;
  return String(jid).replace(/@lid$/i, "").replace(/\D/g, "") || null;
}

async function saveLidMapping(record) {
  const lid = String(record.lid || "").replace(/\D/g, "");
  const customerPhone = normalizePhone(record.customer_phone);
  if (!lid || !customerPhone) return null;

  const row = {
    lid,
    lid_chat_id: record.lid_chat_id || `${lid}@lid`,
    customer_phone: customerPhone,
    chat_id: record.chat_id || `${customerPhone}@c.us`,
    conversation_id: record.conversation_id || null,
    lead_id: record.lead_id || null,
    call_id: record.call_id || null,
    agent_id: record.agent_id || null,
    wa_message_id: record.wa_message_id || null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("whatsapp_lid_mappings")
    .upsert(row, { onConflict: "lid" })
    .select("*")
    .single();

  if (error) {
    console.warn("[WhatsApp Gateway] LID mapping save failed:", error.message);
    return null;
  }

  console.log("WhatsApp LID mapping saved", {
    customerPhone,
    lid,
    conversationId: row.conversation_id,
  });
  return data;
}

async function resolveLidMapping(lidDigits) {
  const lid = String(lidDigits || "").replace(/\D/g, "");
  if (!lid) return null;

  const { data, error } = await supabase
    .from("whatsapp_lid_mappings")
    .select("*")
    .eq("lid", lid)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("[WhatsApp Gateway] LID mapping lookup failed:", error.message);
    return null;
  }

  return data;
}

async function upsertConversation(customerPhone, lastMessage, incrementUnread) {
  const phone = normalizePhone(customerPhone);
  const now = new Date().toISOString();

  const { data: existing } = await supabase
    .from("whatsapp_conversations")
    .select("id, unread_count")
    .eq("customer_phone", phone)
    .maybeSingle();

  if (existing?.id) {
    const unreadCount = incrementUnread
      ? Number(existing.unread_count || 0) + 1
      : Number(existing.unread_count || 0);

    const { data } = await supabase
      .from("whatsapp_conversations")
      .update({
        last_message: lastMessage,
        last_message_at: now,
        unread_count: unreadCount,
        updated_at: now,
        status: "open",
      })
      .eq("id", existing.id)
      .select("id")
      .single();

    return data?.id || existing.id;
  }

  const { data } = await supabase
    .from("whatsapp_conversations")
    .insert({
      customer_phone: phone,
      last_message: lastMessage,
      last_message_at: now,
      unread_count: incrementUnread ? 1 : 0,
      updated_at: now,
      status: "open",
    })
    .select("id")
    .single();

  return data?.id || null;
}

async function saveOutboundMessage({
  customerPhone,
  body,
  waMessageId,
  conversationId,
  callId,
  leadId,
  agentId,
}) {
  const phone = normalizePhone(customerPhone);
  const now = new Date().toISOString();
  const convId =
    conversationId || (await upsertConversation(phone, body, false));

  await supabase.from("whatsapp_messages").insert({
    customer_phone: phone,
    body,
    direction: "outbound",
    status: "sent",
    wa_message_id: waMessageId,
    conversation_id: convId,
    created_at: now,
  });

  return convId;
}

async function saveInboundMessage({
  customerPhone,
  body,
  waMessageId,
  conversationId,
  rawPayload,
}) {
  const phone = normalizePhone(customerPhone) || String(customerPhone || "");
  const now = new Date().toISOString();
  const convId =
    conversationId || (await upsertConversation(phone, body, true));

  const { error } = await supabase.from("whatsapp_messages").insert({
    customer_phone: phone,
    body,
    direction: "inbound",
    status: "received",
    wa_message_id: waMessageId,
    conversation_id: convId,
    created_at: now,
    raw_payload: rawPayload || null,
  });

  if (error) {
    console.warn("[WhatsApp Gateway] inbound insert failed:", error.message);
    return null;
  }

  console.log("Inbound message saved for popup", {
    customerPhone: phone,
    conversationId: convId,
  });
  return convId;
}

app.get("/status", (_req, res) => {
  res.json({
    ok: true,
    ready: clientReady,
    state: clientState,
    hasQr: clientState === "qr",
  });
});

app.post("/send-whatsapp", authMiddleware, async (req, res) => {
  try {
    if (!clientReady) {
      return res.status(503).json({ ok: false, error: "WhatsApp client not ready" });
    }

    const {
      to,
      message,
      callId,
      leadId,
      agentId,
      agentName,
      conversationId,
      mediaBase64,
      mimeType,
      filename,
    } = req.body || {};

    const hasMedia = Boolean(mediaBase64 && mimeType);

    if (!to || (!message && !hasMedia)) {
      return res.status(400).json({ ok: false, error: "to and message or media are required" });
    }

    const normalizedPhone = normalizePhone(to);
    const chatId = String(to).includes("@") ? String(to) : toChatId(normalizedPhone);

    let sent;
    let bodyForDb = String(message || "").trim();

    if (hasMedia) {
      const media = new MessageMedia(String(mimeType), String(mediaBase64), filename || undefined);
      const caption = bodyForDb || undefined;
      sent = await client.sendMessage(chatId, media, caption ? { caption } : undefined);
      if (!bodyForDb) {
        bodyForDb = mimeType.startsWith("image/")
          ? `[صورة: ${filename || "attachment"}]`
          : `[ملف: ${filename || "attachment"}]`;
      }
    } else {
      sent = await client.sendMessage(chatId, String(message));
      bodyForDb = String(message);
    }

    const waMessageId = sent?.id?._serialized || null;

    const convId = await saveOutboundMessage({
      customerPhone: normalizedPhone,
      body: bodyForDb,
      waMessageId,
      conversationId: conversationId || callId || null,
      callId: callId || null,
      leadId: leadId || null,
      agentId: agentId || null,
    });

    const lids = collectOutboundLids(sent);

    try {
      const chat = await sent.getChat();
      const chatLid = lidFromJid(chat?.id?._serialized);
      if (chatLid) lids.push(chatLid);
    } catch {
      // optional enrichment
    }

    for (const lid of [...new Set(lids)]) {
      await saveLidMapping({
        lid,
        lid_chat_id: `${lid}@lid`,
        customer_phone: normalizedPhone,
        chat_id: chatId,
        conversation_id: convId,
        lead_id: leadId || null,
        call_id: callId || null,
        agent_id: agentId || null,
        wa_message_id: waMessageId,
      });
    }

    return res.json({
      ok: true,
      wa_message_id: waMessageId,
      messageId: waMessageId,
      customer_phone: normalizedPhone,
      chatId,
      conversation_id: convId,
      agentName: agentName || null,
    });
  } catch (error) {
    console.error("[WhatsApp Gateway] send-whatsapp failed:", error);
    return res.status(500).json({
      ok: false,
      error: error instanceof Error ? error.message : "send failed",
    });
  }
});

client.on("qr", () => {
  clientState = "qr";
  clientReady = false;
  console.log("[WhatsApp Gateway] Scan QR code");
});

client.on("ready", () => {
  clientReady = true;
  clientState = "ready";
  console.log("[WhatsApp Gateway] Client ready");
});

client.on("auth_failure", (msg) => {
  clientReady = false;
  clientState = "auth_failure";
  console.error("[WhatsApp Gateway] Auth failure:", msg);
});

client.on("disconnected", (reason) => {
  clientReady = false;
  clientState = "disconnected";
  console.warn("[WhatsApp Gateway] Disconnected:", reason);
});

client.on("message", async (msg) => {
  try {
    if (msg.fromMe) return;

    const from = String(msg.from || "");
    const body = String(msg.body || "").trim() || "(no text)";
    const waMessageId = msg.id?._serialized || null;

    console.log("Inbound WhatsApp received", { from, waMessageId });

    let customerPhone = from.replace(/@c\.us$/i, "").replace(/\D/g, "");
    let conversationId = null;
    const rawPayload = {
      from,
      body,
      waMessageId,
      type: msg.type,
    };

    const inboundLid = lidFromJid(from);
    if (inboundLid) {
      rawPayload.lid = inboundLid;
      const mapping = await resolveLidMapping(inboundLid);

      if (mapping?.customer_phone) {
        customerPhone = normalizePhone(mapping.customer_phone);
        conversationId = mapping.conversation_id || null;
        rawPayload.resolvedPhone = customerPhone;
        console.log("Inbound LID resolved to customer phone", {
          lid: inboundLid,
          customerPhone,
        });
      } else {
        console.warn("Inbound LID could not be mapped to real phone", {
          from,
          lid: inboundLid,
        });
        rawPayload.resolvedPhone = null;
        customerPhone = inboundLid;
      }
    } else {
      customerPhone = normalizePhone(customerPhone);
      rawPayload.resolvedPhone = customerPhone;
    }

    await saveInboundMessage({
      customerPhone,
      body,
      waMessageId,
      conversationId,
      rawPayload,
    });
  } catch (error) {
    console.error("[WhatsApp Gateway] inbound handler failed:", error);
  }
});

app.listen(PORT, () => {
  console.log(`[WhatsApp Gateway] HTTP listening on ${PORT}`);
  client.initialize();
});
