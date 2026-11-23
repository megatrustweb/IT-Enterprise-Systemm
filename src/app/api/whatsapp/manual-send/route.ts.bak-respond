import { NextResponse, type NextRequest } from "next/server";
import { resolveCustomerPhoneFromLid } from "@/lib/whatsapp-lid-mapping";
import { readSession, isReadOnlyMonitor } from "@/lib/session";
import { currentLockHolder, locksEnabled } from "@/lib/whatsapp-locks-db";
import { normalizeWhatsAppPhone, looksLikeRealWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { registerGatewayInboundWebhook } from "@/lib/whatsapp-gateway-inbound";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { getWhatsAppGatewayBaseUrl, getWhatsAppGatewayToken, getWhatsAppInboundWebhookUrl } from "@/lib/whatsapp-inbound-url";
import { normalizeCallCenterBrand } from "@/lib/call-center-workspaces";
import {
  resolveWhatsAppSend,
  sendWhatsAppText,
  sendWhatsAppMedia,
  sendWhatsAppAudio,
  isWhatsAppConfigured,
} from "@/lib/whatsapp-send";
import { checkSendAllowed } from "@/lib/whatsapp-rate-limit";
import { whatsAppMediaLimit, formatBytes } from "@/lib/whatsapp-media-utils";
import { autoCatchOwner } from "@/lib/customer-owners-db";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { ensureOdooLeadForWhatsApp } from "@/lib/odoo";
import { checkSendCooldown, cooldownMessage } from "@/lib/whatsapp-send-cooldown";
import { SUPPORT_TEAM, isSupportSendLine } from "@/lib/whatsapp-support";
import { storeMedia, extensionForMime } from "@/lib/whatsapp-media-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function resolvePhoneFromLid(inputPhone: string) {
  const digits = String(inputPhone || "").replace(/\D/g, "");
  if (!digits) return "";

  const normalized = normalizeWhatsAppPhone(digits);
  if (looksLikeRealWhatsAppPhone(normalized)) {
    return normalized;
  }

  const mapped = await resolveCustomerPhoneFromLid(digits);
  if (mapped.data?.customer_phone) {
    return normalizeWhatsAppPhone(mapped.data.customer_phone);
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return normalized;
  }

  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase
    .from("whatsapp_messages")
    .select("customer_phone, wa_message_id, created_at")
    .eq("direction", "outbound")
    .ilike("wa_message_id", `%${digits}@lid%`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.warn("[WhatsApp] failed to resolve LID:", error.message);
    return normalized;
  }

  if (data?.customer_phone) {
    return normalizeWhatsAppPhone(data.customer_phone);
  }

  return normalized;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const { phone, message, leadId, agentId, agentName, customerName, mediaBase64, mimeType, filename, brand, voiceNote, conversationInstance, replyToWaMessageId } =
      body || {};
    // A WhatsApp quoted reply — the wa_message_id of the message being replied to.
    const replyTo = replyToWaMessageId ? String(replyToWaMessageId) : null;
    // The support line is its OWN send pool, not a call-center brand. Passing it
    // through normalizeCallCenterBrand would collapse it to "sanad" and send the
    // reply out on the Egyptian number, so it is resolved before that.
    const isSupportSend = isSupportSendLine(brand);
    const workspaceBrand = isSupportSend
      ? null
      : brand
        ? normalizeCallCenterBrand(brand)
        : null;
    /** What resolveSendInstance should pick a number from. */
    const sendPool: string | null = isSupportSend ? SUPPORT_TEAM : workspaceBrand;

    if (!phone) {
      return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });
    }

    const isVoiceNote = Boolean(voiceNote && mediaBase64);
    const hasMedia = Boolean(mediaBase64 && mimeType) || isVoiceNote;

    // Enforce WhatsApp's own per-type ceiling here too, not only in the browser.
    // The mobile app posts to this same route, and a file WhatsApp will refuse is
    // better stopped with a readable reason than sent and silently dropped.
    if (mediaBase64 && mimeType && !isVoiceNote) {
      // base64 carries 3 bytes in every 4 characters.
      const approxBytes = Math.floor((String(mediaBase64).length * 3) / 4);
      const limit = whatsAppMediaLimit(String(mimeType));
      if (approxBytes > limit) {
        return NextResponse.json(
          {
            ok: false,
            error: `حجم الملف ${formatBytes(approxBytes)} وواتساب أقصى حد عنده ${formatBytes(limit)} لهذا النوع. / File is ${formatBytes(approxBytes)}; WhatsApp allows ${formatBytes(limit)} for this type.`,
            limit,
            size: approxBytes,
          },
          { status: 413 },
        );
      }
    }
    const trimmedMessage = String(message || "").trim();

    if (!hasMedia && !trimmedMessage) {
      return NextResponse.json({ ok: false, error: "message or media is required" }, { status: 400 });
    }

    // ── Conversation lock: whoever is viewing this chat holds it. If a signed-in
    //    caller is NOT the holder, the send is refused — this is what stops two
    //    agents (or the manager) from replying to the same customer at once. No
    //    session (automation/campaigns) is not subject to the lock. ──
    const lockPhone = normalizeWhatsAppPhone(String(phone)) || String(phone).replace(/\D/g, "");
    const session = readSession(req);
    // Read-only campaign monitor may never send.
    if (isReadOnlyMonitor(session)) {
      return NextResponse.json(
        { ok: false, reason: "read_only", error: "وضع المتابعة فقط — لا يمكنك إرسال رسائل", message: "View-only monitor cannot send" },
        { status: 403 },
      );
    }
    if (locksEnabled() && session?.u && lockPhone) {
      const holder = await currentLockHolder(
        lockPhone,
        conversationInstance ? String(conversationInstance).toLowerCase() : null,
      );
      if (holder && holder.lockedBy.toLowerCase() !== String(session.u).toLowerCase()) {
        return NextResponse.json(
          {
            ok: false,
            reason: "locked",
            lockedByName: holder.lockedByName,
            error: `المحادثة مفتوحة حالياً مع ${holder.lockedByName || holder.lockedBy}`,
            message: `Conversation is currently open with ${holder.lockedByName || holder.lockedBy}`,
          },
          { status: 423 },
        );
      }
    }

    const resolvedPhone = await resolvePhoneFromLid(phone);

    if (!resolvedPhone) {
      return NextResponse.json({ ok: false, error: "Invalid phone number" }, { status: 400 });
    }

    // ── Anti-ban cooldown: 1h between messages to the same customer unless they
    //    replied. Applies to all brands & users (agents + manager). ──
    const cooldown = await checkSendCooldown(resolvedPhone);
    if (!cooldown.allowed) {
      const msg = cooldownMessage(cooldown.remainingMinutes);
      return NextResponse.json(
        {
          ok: false,
          reason: "cooldown",
          remainingMinutes: cooldown.remainingMinutes,
          error: msg,
          message: msg,
        },
        { status: 429 },
      );
    }

    // ── Send via the active provider (Cloud API or Evolution). Pick the brand's
    //    number (+ sticky per customer); works even without an explicit brand. ──
    const target = await resolveWhatsAppSend(sendPool, resolvedPhone);
    if (target) {
      // Anti-ban DAILY cap applies to Evolution only — Meta manages limits on the
      // official Cloud API. Support is exempt (it only replies to inbound).
      if (target.provider === "evolution" && !isSupportSend) {
        const rate = await checkSendAllowed(target.numberKey);
        if (!rate.allowed && rate.reason === "daily_cap") {
          return NextResponse.json(
            {
              ok: false,
              error: `تم الوصول للحد اليومي لرقم "${target.numberKey}" (${rate.limits.maxPerDay} رسالة) لحماية الرقم من البلوك. / Daily send cap reached for "${target.numberKey}".`,
              reason: "daily_cap",
              usage: rate.usage,
              limits: rate.limits,
            },
            { status: 429 },
          );
        }
      }

      const evo = isVoiceNote
        ? await sendWhatsAppAudio(target, resolvedPhone, String(mediaBase64))
        : hasMedia
          ? await sendWhatsAppMedia(target, resolvedPhone, {
              mediaBase64: String(mediaBase64),
              mimeType: String(mimeType),
              filename: filename ? String(filename) : undefined,
              caption: trimmedMessage || undefined,
            })
          : await sendWhatsAppText(target, resolvedPhone, trimmedMessage, replyTo);

      if (!evo.ok) {
        return NextResponse.json(
          { ok: false, error: evo.error || "WhatsApp send failed", via: target.provider, resolvedPhone },
          { status: evo.status || 502 },
        );
      }

      const savedBody = isVoiceNote
        ? "🎤 رسالة صوتية"
        : hasMedia
          ? trimmedMessage ||
            (String(mimeType).startsWith("image/")
              ? `[صورة: ${filename || "attachment"}]`
              : `[ملف: ${filename || "attachment"}]`)
          : trimmedMessage;

      // Record which pool number this went out on so the customer STICKS to it, and
      // (for voice) keep the audio so the agent/admin can replay it later.
      const rawPayload: Record<string, unknown> = { instance: target.numberKey };
      // Remember what this message quoted so the thread shows the reply preview.
      if (replyTo) rawPayload.context = { id: replyTo };
      if (isVoiceNote) {
        rawPayload.media_kind = "audio";
        rawPayload.media_mime = String(mimeType || "audio/ogg");
        rawPayload.media_data_url = `data:${String(mimeType || "audio/ogg")};base64,${String(mediaBase64)}`;
      } else if (hasMedia && evo.wa_message_id) {
        // Keep what WE sent too, so the thread reads as a conversation rather than
        // a list of "[ملف]" placeholders next to the customer's visible media.
        const mime = String(mimeType || "application/octet-stream").split(";")[0].trim();
        const buffer = Buffer.from(String(mediaBase64), "base64");
        await storeMedia(target.numberKey, evo.wa_message_id, extensionForMime(mime), buffer).catch(() => null);
        rawPayload.media = {
          kind: mime.startsWith("image/") ? "image"
            : mime.startsWith("video/") ? "video"
            : mime.startsWith("audio/") ? "audio"
            : "document",
          mimetype: mime,
          filename: filename || undefined,
          size: buffer.length,
          stored: true,
        };
      }

      const saved = await saveWhatsAppOutboundEvent({
        customer_phone: resolvedPhone,
        body: savedBody,
        status: "sent",
        wa_message_id: evo.wa_message_id,
        conversation_id: leadId || null,
        lead_id: leadId || null,
        call_id: null,
        agent_id: agentId || null,
        brand: (workspaceBrand || target.numberKey) as typeof workspaceBrand,
        raw_payload: rawPayload,
      });

      // Auto-catch: register this customer under the sending agent (if not owned).
      const caught = await autoCatchOwner(resolvedPhone, agentId, agentName);

      // Attribute a CRM lead to the sending agent — a WhatsApp customer they reply
      // to becomes a lead on their Odoo page. Fire-and-forget; support sends and
      // Sanad (its own inbound/donation pipeline) are excluded.
      if (!isSupportSend && agentId && workspaceBrand && workspaceBrand !== "sanad") {
        void (async () => {
          try {
            const { data: agent } = await getAgentByUsername(String(agentId));
            await ensureOdooLeadForWhatsApp({
              phone: resolvedPhone,
              name: customerName ?? null,
              brand: workspaceBrand,
              agentEmail: agent?.email ?? null,
              agentName: agent?.display_name ?? agentName ?? null,
            });
          } catch {
            /* best-effort — CRM must never affect sending */
          }
        })();
      }

      return NextResponse.json({
        ok: true,
        via: target.provider,
        autoCaught: caught.caught,
        owner: caught.owner,
        wa_message_id: evo.wa_message_id,
        resolvedPhone,
        savedToSupabase: Boolean(saved.message || saved.conversation),
        deliveryStatus: saved.message?.status ?? "sent",
        status: saved.message?.status ?? "sent",
        brand: workspaceBrand,
      });
    }

    // Evolution is the primary system: if it's configured but no number is
    // connected, say so clearly instead of falling through to the dead gateway.
    if (isWhatsAppConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "رقم الواتساب غير متصل. أعد ربطه من: لوحة التحكم ← توصيل أرقام الواتساب. / WhatsApp number is disconnected — reconnect it from Dashboard → WhatsApp Numbers.",
          reason: "no_connected_instance",
        },
        { status: 503 },
      );
    }

    // ── Fallback: legacy gateway (whatsapp-web.js) ──
    const gatewayUrl = getWhatsAppGatewayBaseUrl(workspaceBrand);
    const gatewayToken = getWhatsAppGatewayToken(workspaceBrand);

    if (!gatewayUrl || !gatewayToken) {
      return NextResponse.json(
        {
          ok: false,
          error: "WhatsApp gateway environment variables are missing",
          hasGatewayUrl: Boolean(gatewayUrl),
          hasGatewayToken: Boolean(gatewayToken),
        },
        { status: 500 },
      );
    }

    console.log("[WhatsApp] manual send recipient resolved:", {
      inputPhone: phone,
      resolvedPhone,
    });

    const inboundWebhookUrl = getWhatsAppInboundWebhookUrl(workspaceBrand);
    void registerGatewayInboundWebhook(workspaceBrand);

    const response = await fetch(`${gatewayUrl}/send-whatsapp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${gatewayToken}`,
      },
      body: JSON.stringify({
        to: resolvedPhone,
        message: trimmedMessage || undefined,
        mediaBase64: hasMedia ? String(mediaBase64) : undefined,
        mimeType: hasMedia ? String(mimeType) : undefined,
        filename: filename ? String(filename) : undefined,
        callId: `manual-${Date.now()}`,
        leadId: leadId || null,
        agentId: agentId || null,
        agentName: agentName || null,
        customerName: customerName || null,
        webhookUrl: inboundWebhookUrl,
        inboundWebhookUrl,
        callbackUrl: inboundWebhookUrl,
        brand: workspaceBrand || undefined,
      }),
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: result?.error || "WhatsApp gateway send failed",
          gatewayStatus: response.status,
          gatewayResult: result,
          resolvedPhone,
        },
        { status: response.status || 500 },
      );
    }

    const waMessageId =
      (typeof result?.wa_message_id === "string" && result.wa_message_id) ||
      (typeof result?.messageId === "string" && result.messageId) ||
      (typeof result?.id === "string" && result.id) ||
      null;

    const savedBody = hasMedia
      ? trimmedMessage ||
        (String(mimeType).startsWith("image/")
          ? `[صورة: ${filename || "attachment"}]`
          : `[ملف: ${filename || "attachment"}]`)
      : trimmedMessage;

    const saved = await saveWhatsAppOutboundEvent({
      customer_phone: resolvedPhone,
      body: savedBody,
      status: "sent",
      wa_message_id: waMessageId,
      conversation_id: leadId || null,
      lead_id: leadId || null,
      call_id: null,
      agent_id: agentId || null,
      brand: workspaceBrand,
    });

    if (saved.messageError || saved.conversationError) {
      console.warn("[WhatsApp] manual outbound save failed:", {
        messageError: saved.messageError?.message,
        conversationError: saved.conversationError?.message,
      });
    }

    return NextResponse.json({
      ...result,
      resolvedPhone,
      savedToSupabase: Boolean(saved.message || saved.conversation),
      inboundWebhookUrl,
      deliveryStatus: saved.message?.status ?? "sent",
      status: saved.message?.status ?? "sent",
      brand: workspaceBrand,
    });
  } catch (error: unknown) {
    console.error("[WhatsApp] manual-send API error:", error);

    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Failed to send WhatsApp message",
      },
      { status: 500 },
    );
  }
}
