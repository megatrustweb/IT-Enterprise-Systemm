import { NextRequest, NextResponse } from "next/server";
import { readSession, isReadOnlyMonitor } from "@/lib/session";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { saveWhatsAppOutboundEvent } from "@/lib/whatsapp-inbound-store";
import { autoCatchOwner } from "@/lib/customer-owners-db";
import { resolveWhatsAppSend, sendWhatsAppTemplate } from "@/lib/whatsapp-send";
import { buildTemplateComponents } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/cloud/send-template
 * Open a chat with a number using an APPROVED template (business-initiated). This
 * is the official, ban-safe replacement for the old "cold send" — the ONLY way to
 * message someone who never contacted us / is outside the 24h window.
 *
 * Body: { phone, brand?, templateName, language, variables?: string[], body?, agentId?, agentName?, leadId? }
 */
export async function POST(req: NextRequest) {
  try {
    const s = readSession(req);
    if (!s?.u) return NextResponse.json({ ok: false, error: "not signed in" }, { status: 401 });
    if (isReadOnlyMonitor(s)) {
      return NextResponse.json({ ok: false, error: "وضع المتابعة فقط — لا يمكنك الإرسال" }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as
      | {
          phone?: string;
          brand?: string;
          templateName?: string;
          language?: string;
          variables?: string[];
          body?: string;
          agentId?: string;
          agentName?: string;
          leadId?: string;
        }
      | null;

    const phone = normalizeWhatsAppPhone(String(body?.phone || "")) || String(body?.phone || "").replace(/\D/g, "");
    const templateName = String(body?.templateName || "").trim();
    const language = String(body?.language || "").trim() || "ar";
    if (!phone) return NextResponse.json({ ok: false, error: "phone is required" }, { status: 400 });
    if (!templateName) return NextResponse.json({ ok: false, error: "templateName is required" }, { status: 400 });

    const target = await resolveWhatsAppSend(body?.brand, phone);
    if (!target) {
      return NextResponse.json(
        { ok: false, error: "لا يوجد رقم واتساب متاح لهذا الخط. / No available WhatsApp number for this line.", reason: "no_number" },
        { status: 503 },
      );
    }
    if (target.provider !== "cloud") {
      return NextResponse.json(
        { ok: false, error: "القوالب تعمل فقط على واتساب الرسمي (Cloud API). / Templates require the official Cloud API." },
        { status: 400 },
      );
    }

    const components = buildTemplateComponents(body?.variables || []);
    const sent = await sendWhatsAppTemplate(target, phone, templateName, language, components);
    if (!sent.ok) {
      return NextResponse.json({ ok: false, error: sent.error || "template send failed", resolvedPhone: phone }, { status: sent.status || 502 });
    }

    // A readable line for the thread — the caller may pass the rendered body.
    const displayBody = String(body?.body || "").trim() || `📋 قالب: ${templateName}`;
    const agentId = body?.agentId || String(s.u);
    const agentName = body?.agentName || undefined;

    const saved = await saveWhatsAppOutboundEvent({
      customer_phone: phone,
      body: displayBody,
      status: "sent",
      wa_message_id: sent.wa_message_id,
      conversation_id: body?.leadId || null,
      lead_id: body?.leadId || null,
      call_id: null,
      agent_id: agentId,
      brand: null,
      raw_payload: { instance: target.numberKey, template: templateName, template_lang: language },
    });

    const caught = await autoCatchOwner(phone, agentId, agentName, target.numberKey);

    return NextResponse.json({
      ok: true,
      via: "cloud",
      wa_message_id: sent.wa_message_id,
      resolvedPhone: phone,
      autoCaught: caught.caught,
      owner: caught.owner,
      savedToSupabase: Boolean(saved.message || saved.conversation),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "send-template failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
