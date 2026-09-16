import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { getAgentByUsername } from "@/lib/call-center-agents-db";
import { recordSanadDonation } from "@/lib/odoo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/sanad/donation
 * Record a charity-compliant donation (serial receipt + donor + classification)
 * and reflect it on the outreach lead. Allowed for Sanad agents and managers.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  const isSanadAgent = String(session?.b || "").toLowerCase() === "sanad";
  if (!session || (!isSanadAgent && !canManageCallCenter(session))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const amount = Number(String(body?.amount ?? "").toString().replace(/[^\d.]/g, ""));
  if (!amount || amount <= 0) {
    return NextResponse.json({ ok: false, error: "مبلغ التبرع غير صحيح" }, { status: 400 });
  }

  // The collecting agent = the signed-in user (so the receipt is attributed correctly).
  const { data: agent } = await getAgentByUsername(session.u);

  const result = await recordSanadDonation({
    amount,
    donorName: (body?.donorName as string) || null,
    phone: (body?.phone as string) || null,
    isCompany: Boolean(body?.isCompany),
    idNumber: (body?.idNumber as string) || null,
    address: (body?.address as string) || null,
    dtype: (body?.dtype as string) || "general",
    caseName: (body?.caseName as string) || null,
    method: (body?.method as string) || "cash",
    status: (body?.status as string) || "collected",
    agentEmail: agent?.email ?? null,
    agentName: agent?.display_name ?? null,
    leadId: body?.leadId ? Number(body.leadId) : null,
  });

  if (!result.ok) {
    return NextResponse.json({ ok: false, error: result.error || "failed" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, receiptNo: result.receiptNo, donationId: result.donationId, leadId: result.leadId });
}
