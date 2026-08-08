import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { estimateCampaign } from "@/lib/campaign-pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/campaign/estimate  { brand, recipients:[phones], strategy }
 * Live cost of a campaign BEFORE launch, at Meta's per-market marketing rate,
 * shown in USD + EGP + SAR. Warm recipients (open 24h session) are free; new
 * numbers are billed per marketing template.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as
    | { brand?: string; recipients?: string[]; strategy?: "session_first" | "template_all" }
    | null;
  const brand = body?.brand ?? null;
  const recipients = Array.isArray(body?.recipients) ? body!.recipients : [];
  const strategy = body?.strategy === "template_all" ? "template_all" : "session_first";

  const est = await estimateCampaign({ brand, phones: recipients, strategy });
  return NextResponse.json({ ok: true, ...est });
}
