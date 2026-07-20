import { NextRequest, NextResponse } from "next/server";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getOptInStatusBatch } from "@/lib/whatsapp-optin";
import { createCampaign, listCampaigns } from "@/lib/whatsapp-campaigns-db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/whatsapp/campaign — recent campaigns with progress. */
export async function GET() {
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
  try {
    const body = (await request.json()) as {
      name?: string;
      brand?: string;
      template?: string;
      createdBy?: string;
      recipients?: Array<{ phone: string; variables?: Record<string, string> }>;
    };

    const name = String(body.name || "").trim();
    const template = String(body.template || "").trim();
    if (!name) return NextResponse.json({ ok: false, error: "name is required" }, { status: 400 });
    if (!template) return NextResponse.json({ ok: false, error: "template is required" }, { status: 400 });

    // Normalize + dedupe recipients.
    const map = new Map<string, Record<string, string>>();
    for (const r of body.recipients || []) {
      const phone = normalizeWhatsAppPhone(String(r.phone || ""));
      if (phone && !map.has(phone)) map.set(phone, r.variables || {});
    }
    const phones = [...map.keys()];
    if (!phones.length) return NextResponse.json({ ok: false, error: "no valid recipients" }, { status: 400 });

    // Opt-in filter: keep only numbers that have messaged us.
    const optIn = await getOptInStatusBatch(phones);
    const allowedSet = new Set(optIn.filter((s) => s.allowedForCampaign).map((s) => s.phone));
    const allowed = phones.filter((p) => allowedSet.has(p)).map((p) => ({ phone: p, variables: map.get(p) }));
    const skippedCount = phones.length - allowed.length;

    const { campaign, error } = await createCampaign({
      name,
      brand: body.brand || null,
      template,
      createdBy: body.createdBy || null,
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
