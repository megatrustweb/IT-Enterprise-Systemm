import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/calls/live — the calls active RIGHT NOW (for the manager live board).
 * Manager/admin only. Stale rows (listener stopped) older than 30s are ignored.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: true, live: [] });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data, error } = await supabase
    .from("cc_live_calls")
    .select("extension, agent_username, agent_name, peer, direction, state, started_at, updated_at")
    .order("started_at", { ascending: true });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  // Guard against a dead listener: ignore rows not refreshed in the last 30s.
  const cutoff = Date.now() - 30_000;
  const live = (data || []).filter((r) => {
    const u = r.updated_at ? new Date(r.updated_at as string).getTime() : 0;
    return u >= cutoff;
  });

  return NextResponse.json({ ok: true, live, serverTime: new Date().toISOString() });
}
