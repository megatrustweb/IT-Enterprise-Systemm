import { NextRequest, NextResponse } from "next/server";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getOptInStatusBatch } from "@/lib/whatsapp-optin";
import { createCampaign, listCampaigns } from "@/lib/whatsapp-campaigns-db";
import { readSession, canManageCallCenter, type SessionPayload } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Who may launch/list campaigns. The middleware floor only proves a caller is
 * signed in; before this gate ANY agent could launch a mass WhatsApp blast (ban
 * risk — see the White Friday incident) or spoof the createdBy attribution.
 * Managers/admins may; plus the SAME named monitor exception the middleware keeps
 * for the Campaigns page (Toqa, m_44077) so she can run her own campaign. Every
 * other account — ordinary agents and other monitors — is refused.
 */
const CAMPAIGN_LAUNCH_EXCEPTIONS = new Set(["m_44077"]);
function canLaunchCampaign(session: SessionPayload | null): boolean {
  if (!session?.u) return false;
  if (canManageCallCenter(session)) return true;
  return CAMPAIGN_LAUNCH_EXCEPTIONS.has(String(session.u).toLowerCase());
}
function campaignForbidden() {
  return NextResponse.json(
    { ok: false, error: "forbidden", message: "الحملات لإدارة الكول سنتر بس." },
    { status: 403 },
  );
}

/** GET /api/whatsapp/campaign — recent campaigns with progress. */
export async function GET(request: NextRequest) {
  if (!canLaunchCampaign(readSession(request))) return campaignForbidden();
  const campaigns = await listCampaigns(30);
  return NextResponse.json({ ok: true, campaigns });
}

/**
 * POST /api/whatsapp/campaign
 * Body: { name, brand?, template, createdBy?, recipients: [{phone, variables?}] }
 * Cold (not opted-in) numbers are automatically filtered out and counted as
 * skipped. The campaign then sends paced by the cron processor.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canLaunchCampaign(session)) return campaignForbidden();
  try {
    const body = (await request.json()) as {
      name?: string;
      brand?: string;
      template?: string;
      createdBy?: string;
      recipients?: Array<{ phone: string; variables?: Record<string, string> }>;
      // Official template campaign (business-initiated, ban-safe for new numbers).
      templateName?: string;
      templateLang?: string;
      // Carousel template: campaign-level BODY vars (after the per-recipient name)
      // + one card per product (Meta media id or https link + caption).
      carousel?: { body?: string[]; cards?: Array<{ id?: string; cap?: string }> };
    };

    const name = String(body.name || "").trim();
    const template = String(body.template || "").trim();
    const templateName = String(body.templateName || "").trim();
    const isTemplate = Boolean(templateName);
    if (!name) return NextResponse.json({ ok: false, error: "name is required" }, { status: 400 });
    if (!template && !isTemplate)
      return NextResponse.json({ ok: false, error: "template is required" }, { status: 400 });

    // Normalize + dedupe recipients.
    const map = new Map<string, Record<string, string>>();
    for (const r of body.recipients || []) {
      const phone = normalizeWhatsAppPhone(String(r.phone || ""));
      if (phone && !map.has(phone)) map.set(phone, r.variables || {});
    }
    const phones = [...map.keys()];
    if (!phones.length) return NextResponse.json({ ok: false, error: "no valid recipients" }, { status: 400 });

    // Opt-in filter for FREE-FORM campaigns only: keep numbers that messaged us.
    // TEMPLATE campaigns are business-initiated and Meta-approved, so they may go
    // to brand-new numbers — the cold filter is skipped.
    let allowed: Array<{ phone: string; variables?: Record<string, string> }>;
    let skippedCount: number;
    if (isTemplate) {
      allowed = phones.map((p) => ({ phone: p, variables: map.get(p) }));
      skippedCount = 0;
    } else {
      const optIn = await getOptInStatusBatch(phones);
      const allowedSet = new Set(optIn.filter((s) => s.allowedForCampaign).map((s) => s.phone));
      allowed = phones.filter((p) => allowedSet.has(p)).map((p) => ({ phone: p, variables: map.get(p) }));
      skippedCount = phones.length - allowed.length;
    }

    // Template campaigns carry a marker in the template field so the processor
    // sends the approved template instead of rendering free-form spintax. A
    // carousel also stashes its campaign-level body vars + cards in the marker.
    const carousel =
      body.carousel && Array.isArray(body.carousel.cards) && body.carousel.cards.length
        ? {
            body: (body.carousel.body || []).map((v) => String(v ?? "")),
            cards: body.carousel.cards.map((c) => ({ id: String(c.id || ""), cap: String(c.cap || "") })),
          }
        : null;
    const templateField = isTemplate
      ? `@@TPL@@${JSON.stringify({ name: templateName, lang: body.templateLang || "ar", ...(carousel ? { carousel } : {}) })}`
      : template;

    const { campaign, error } = await createCampaign({
      name,
      brand: body.brand || null,
      template: templateField,
      // Attribution comes from the verified session, never the client-supplied
      // body — otherwise a caller could pin a campaign on someone else.
      createdBy: String(session?.u || body.createdBy || "") || null,
      recipients: allowed,
      skippedCount,
    });

    if (error || !campaign) {
      return NextResponse.json(
        { ok: false, error: error || "failed to create campaign", hint: "Run supabase/whatsapp_campaigns.sql" },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      campaign,
      accepted: allowed.length,
      skippedColdNumbers: skippedCount,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "campaign create failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
