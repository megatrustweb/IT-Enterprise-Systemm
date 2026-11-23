import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { setCampaignStatus } from "@/lib/whatsapp-campaigns-db";
import { forgetCampaignStats } from "@/lib/campaign-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/campaign/control  { id, action: "pause" | "resume" | "cancel" }
 *
 * The cron processor only sends for campaigns whose status is "running", so pausing is just
 * a status change: nothing is deleted, the pending recipients stay pending, and "resume"
 * picks up exactly where it stopped. "cancel" ends the campaign for good (its pending
 * recipients are never sent).
 *
 * Who may: admins, managers and supervisors, plus Toqa (m_44077), the one campaign monitor
 * allowed to launch campaigns (see CAMPAIGN_LAUNCH_EXCEPTIONS in middleware.ts).
 */
const LAUNCH_EXCEPTIONS = new Set(["m_44077"]);

const NEXT: Record<string, { from: string[]; to: "running" | "paused" | "cancelled" }> = {
  pause: { from: ["running"], to: "paused" },
  resume: { from: ["paused"], to: "running" },
  cancel: { from: ["running", "paused"], to: "cancelled" },
};

export async function POST(req: NextRequest) {
  const s = readSession(req);
  if (!s?.u) return NextResponse.json({ ok: false, error: "not signed in" }, { status: 401 });
  const r = String(s.r || "").toLowerCase();
  const ar = String(s.ar || "").toLowerCase();
  const allowed =
    r === "admin" || r === "manager" || ar === "manager" || ar === "supervisor" || LAUNCH_EXCEPTIONS.has(String(s.u).toLowerCase());
  if (!allowed) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { id?: string; action?: string } | null;
  const id = String(body?.id || "").trim();
  const step = NEXT[String(body?.action || "")];
  if (!/^[0-9a-f-]{36}$/i.test(id) || !step) return NextResponse.json({ ok: false, error: "bad request" }, { status: 400 });

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "database not configured" }, { status: 500 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: row, error } = await supabase.from("whatsapp_campaigns").select("id, status").eq("id", id).maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  if (!row) return NextResponse.json({ ok: false, error: "campaign not found" }, { status: 404 });
  if (!step.from.includes(String(row.status))) {
    return NextResponse.json({ ok: false, error: `campaign is ${row.status}` }, { status: 409 });
  }

  await setCampaignStatus(id, step.to);
  forgetCampaignStats(id);
  console.info(`[campaign-control] ${s.u} ${body?.action} ${id}: ${row.status} -> ${step.to}`);
  return NextResponse.json({ ok: true, id, status: step.to });
}
