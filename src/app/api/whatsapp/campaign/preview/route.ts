import { NextRequest, NextResponse } from "next/server";
import { countVariations, previewVariations, type TemplateVars } from "@/lib/whatsapp-template";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/campaign/preview  { template, variables?, count? }
 * Shows how many unique variants a spintax template produces + sample renders,
 * so you can verify variation before launching a campaign.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      template?: string;
      variables?: TemplateVars;
      count?: number;
    };

    const template = String(body.template || "");
    if (!template.trim()) {
      return NextResponse.json({ ok: false, error: "template is required" }, { status: 400 });
    }

    const count = Math.min(Math.max(Number(body.count ?? 5), 1), 20);
    const totalVariations = countVariations(template);
    const samples = previewVariations(template, body.variables || {}, count);

    return NextResponse.json({
      ok: true,
      totalVariations,
      samples,
      lowVariationWarning: totalVariations < 5,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "preview failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
