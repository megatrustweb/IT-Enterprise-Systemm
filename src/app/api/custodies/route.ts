import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Temporary custodies. The temporary_custodies table is server-only now; the
// browser talks to this route (signed session) instead of the public anon key.
// Backs the assets, employee-profile and support pages — a caller must be able
// to reach at least one. Writes are column-allow-listed.
const CUSTODY_PAGES = ["/dashboard/assets", "/dashboard/employees", "/dashboard/support"];

const WRITABLE = [
  "employee_id",
  "source_type",
  "asset_id",
  "start_date",
  "start_time",
  "end_date",
  "end_time",
  "duration_hours",
  "created_by",
  "status",
  "returned_at",
] as const;

const SELECT_WITH_EMBEDS = `
  *,
  employees(id, full_name, job_title),
  assets(id, name, asset_tag, serial_number, category, manufacturer, model, specs)
`;

async function canAccessAny(session: Parameters<typeof sessionCanAccessPage>[0], pages: string[]): Promise<boolean> {
  for (const p of pages) {
    if (await sessionCanAccessPage(session, p)) return true;
  }
  return false;
}

function pick(src: unknown, cols: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (src && typeof src === "object") {
    const obj = src as Record<string, unknown>;
    for (const k of cols) {
      if (obj[k] !== undefined) out[k] = obj[k];
    }
  }
  return out;
}

function serviceClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!(await canAccessAny(session, CUSTODY_PAGES))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const employeeId = new URL(req.url).searchParams.get("employee_id");
  let query = supabase
    .from("temporary_custodies")
    .select(SELECT_WITH_EMBEDS)
    .order("created_at", { ascending: false });
  if (employeeId) {
    query = query.eq("employee_id", Number(employeeId));
  }
  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, custodies: data ?? [] });
}

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!(await canAccessAny(session, CUSTODY_PAGES))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const body = await req.json().catch(() => null);
  const action = body?.action;

  if (action === "create") {
    const payload = pick(body?.payload, WRITABLE);
    if (!Object.keys(payload).length) {
      return NextResponse.json({ ok: false, error: "payload required" }, { status: 400 });
    }
    const { data, error } = await supabase
      .from("temporary_custodies")
      .insert(payload)
      .select("*")
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, custody: data });
  }

  if (action === "update") {
    const id = Number(body.id);
    const payload = pick(body?.payload, WRITABLE);
    if (!Number.isFinite(id) || !Object.keys(payload).length) {
      return NextResponse.json({ ok: false, error: "id and payload required" }, { status: 400 });
    }
    const { data, error } = await supabase
      .from("temporary_custodies")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, custody: data });
  }

  if (action === "delete") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ ok: false, error: "id required" }, { status: 400 });
    }
    const { error } = await supabase.from("temporary_custodies").delete().eq("id", id);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}
