import { NextRequest, NextResponse } from "next/server";
import { getOptInStatus, getOptInStatusBatch } from "@/lib/whatsapp-optin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/optin/check  { phones: [...] }  or  { phone: "..." }
 * Pre-filter a campaign list: returns which numbers are safe to message
 * (opted in) and which are cold (blocked). Use before running a campaign.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { phones?: string[]; phone?: string };

    if (body.phone && !body.phones) {
      const status = await getOptInStatus(body.phone);
      return NextResponse.json({ ok: true, status });
    }

    const phones = Array.isArray(body.phones) ? body.phones.slice(0, 2000) : [];
    if (!phones.length) {
      return NextResponse.json({ ok: false, error: "phones[] or phone is required" }, { status: 400 });
    }

    const statuses = await getOptInStatusBatch(phones);
    const allowed = statuses.filter((s) => s.allowedForCampaign);
    const blocked = statuses.filter((s) => !s.allowedForCampaign);

    return NextResponse.json({
      ok: true,
      total: statuses.length,
      allowedCount: allowed.length,
      blockedCount: blocked.length,
      allowed: allowed.map((s) => s.phone),
      blocked: blocked.map((s) => s.phone),
      statuses,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "opt-in check failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
