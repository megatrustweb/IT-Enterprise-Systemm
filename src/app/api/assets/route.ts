import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Assets inventory. The assets table is server-only now; the browser talks to
// this route (signed session) instead of hitting Supabase with the public anon
// key. Authorization: this route backs three pages (assets inventory, the
// employee profile, and the support desk) — a caller must be able to reach at
// least one of them, not merely hold any session. Writes are column-allow-listed
// (no id/created_at/unknown-column injection).
const ASSET_PAGES = ["/dashboard/assets", "/dashboard/employees", "/dashboard/support"];

const WRITABLE = [
  "name",
  "category",
  "serial_number",
  "status",
  "price",
  "assigned_to",
  "asset_tag",
  "manufacturer",
  "model",
  "specs",
  "warranty_expiry",
  "purchase_cost",
  "warehouse_location",
  "assigned_at",
  "employee_id",
] as const;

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
  if (!(await canAccessAny(session, ASSET_PAGES))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const url = new URL(req.url);
  const resource = url.searchParams.get("resource") || "list";

  if (resource === "bootstrap") {
    const [assetsResult, employeesResult, departmentsResult] = await Promise.all([
      supabase.from("assets").select("*").order("id", { ascending: true }),
      supabase.from("employees").select("id, full_name, job_title, email, departments(id, name)"),
      supabase.from("departments").select("id, name").order("name", { ascending: true }),
    ]);
    if (assetsResult.error) {
      return NextResponse.json({ ok: false, error: assetsResult.error.message }, { status: 500 });
    }
    return NextResponse.json({
      ok: true,
      assets: assetsResult.data ?? [],
      employees: employeesResult.error ? [] : employeesResult.data ?? [],
      departments: departmentsResult.error ? [] : departmentsResult.data ?? [],
    });
  }

  if (resource === "tag-count") {
    const category = url.searchParams.get("category") || "";
    const { count, error } = await supabase
      .from("assets")
      .select("id", { count: "exact", head: true })
      .eq("category", category);
    if (error) return NextResponse.json({ ok: true, count: 0 });
    return NextResponse.json({ ok: true, count: count ?? 0 });
  }

  const employeeId = url.searchParams.get("employee_id");
  let query = supabase.from("assets").select("*");
  if (employeeId) {
    query = query.eq("employee_id", Number(employeeId));
  } else {
    query = query.order("id", { ascending: true });
  }
  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, assets: data ?? [] });
}

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!(await canAccessAny(session, ASSET_PAGES))) {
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
    const { data, error } = await supabase.from("assets").insert(payload).select("*").single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, asset: data });
  }

  if (action === "update") {
    const id = Number(body.id);
    const payload = pick(body?.payload, WRITABLE);
    if (!Number.isFinite(id) || !Object.keys(payload).length) {
      return NextResponse.json({ ok: false, error: "id and payload required" }, { status: 400 });
    }
    const { data, error } = await supabase
      .from("assets")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, asset: data });
  }

  if (action === "delete") {
    const id = Number(body.id);
    if (!Number.isFinite(id)) {
      return NextResponse.json({ ok: false, error: "id required" }, { status: 400 });
    }
    const { error } = await supabase.from("assets").delete().eq("id", id);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}
