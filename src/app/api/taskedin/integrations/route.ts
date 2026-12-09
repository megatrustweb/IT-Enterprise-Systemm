import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * POST /api/taskedin/integrations — persist one Taskedin sync-target config.
 * Moved off the browser's anon client (item 10). taskedin_api_integrations is a
 * forward-looking scaffold that does not exist in every environment; when it is
 * absent the save degrades to { ok:false, reason:"no_table" } and the page keeps
 * the change locally and shows its "saved locally" hint, exactly as before.
 */
export async function POST(req: NextRequest) {
  if (!readSession(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const body = (await req.json().catch(() => null)) as {
    sync_target?: string;
    api_key?: string;
    webhook_url?: string | null;
    is_active?: boolean;
  } | null;

  const syncTarget = String(body?.sync_target || "").trim();
  if (!syncTarget) return NextResponse.json({ ok: false, error: "sync_target is required" }, { status: 400 });

  const { error } = await supabase.from("taskedin_api_integrations").upsert(
    {
      sync_target: syncTarget,
      api_key: String(body?.api_key || ""),
      webhook_url: body?.webhook_url || null,
      is_active: Boolean(body?.is_active),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "sync_target" },
  );

  if (error) {
    return NextResponse.json({ ok: false, reason: "no_table", message: error.message });
  }
  return NextResponse.json({ ok: true });
}
