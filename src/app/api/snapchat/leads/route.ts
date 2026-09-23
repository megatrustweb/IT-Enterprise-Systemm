import { NextRequest, NextResponse } from "next/server";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { snapStatus } from "@/lib/snapchat-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/snapchat/leads
 *
 * The recent Snapchat lead log, for the "Snapchat" tab in MegaChat. The admin page
 * reads the same log from /api/snapchat/forms, but that route is admin-only because
 * it also returns the connection state and calls Snap's Ads API. Campaign monitors
 * and Call Center managers need to watch the leads arrive without any of that, so
 * this route returns the log alone — no tokens, no HMAC secrets, no form catalogue.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!isReadOnlyMonitor(session) && !canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const status = await snapStatus();
  return NextResponse.json({
    ok: true,
    connected: status.connected,
    leads: status.recent_leads,
    forms: status.linked_forms.map((f) => ({ form_id: f.form_id, form_name: f.form_name, brand: f.brand })),
  });
}
