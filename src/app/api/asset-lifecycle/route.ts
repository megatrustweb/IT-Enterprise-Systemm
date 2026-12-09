import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Asset lifecycle events (assigned / returned / transferred). The
// asset_lifecycle_events table is server-only now; the browser talks to this
// route (signed session) instead of the public anon key.
function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function GET(req: NextRequest) {
  if (!readSession(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const assetId = Number(new URL(req.url).searchParams.get("asset_id"));
  if (!Number.isFinite(assetId)) {
    return NextResponse.json({ ok: false, error: "asset_id required" }, { status: 400 });
  }
  const { data, error } = await supabase
    .from("asset_lifecycle_events")
    .select(
      "id, asset_id, event_type, employee_id, employee_name, from_employee_id, from_employee_name, note, created_at",
    )
    .eq("asset_id", assetId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, events: data ?? [] });
}

export async function POST(req: NextRequest) {
  if (!readSession(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "payload required" }, { status: 400 });
  }
  const { error } = await supabase.from("asset_lifecycle_events").insert({
    asset_id: body.asset_id,
    event_type: body.event_type,
    employee_id: body.employee_id ?? null,
    employee_name: body.employee_name ?? null,
    from_employee_id: body.from_employee_id ?? null,
    from_employee_name: body.from_employee_name ?? null,
    note: body.note ?? null,
  });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
