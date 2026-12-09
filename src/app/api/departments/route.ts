import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Departments. The departments table is server-only now; the browser talks to
// this route (signed session) instead of hitting Supabase with the public anon
// key. Default list is the lightweight {id,name}; ?with_employees=1 embeds the
// department roster for the departments page.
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

  const withEmployees = new URL(req.url).searchParams.get("with_employees") === "1";
  const query = withEmployees
    ? supabase
        .from("departments")
        .select("id, name, employees(id, full_name, job_title, email, phone)")
        .order("id", { ascending: true })
    : supabase.from("departments").select("id, name").order("name", { ascending: true });

  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, departments: data ?? [] });
}

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  // Creating a department is a management action (GET stays open to any staff).
  if (!(await sessionCanAccessPage(session, "/dashboard/departments"))) {
    return NextResponse.json({ ok: false, error: "forbidden", message: "إدارة الأقسام للأدمن/IT بس." }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const body = await req.json().catch(() => null);
  const name = String(body?.name || "").trim();
  if (!name) return NextResponse.json({ ok: false, error: "name required" }, { status: 400 });

  const { data, error } = await supabase.from("departments").insert({ name }).select("id, name").single();
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, department: data });
}

export async function DELETE(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!(await sessionCanAccessPage(session, "/dashboard/departments"))) {
    return NextResponse.json({ ok: false, error: "forbidden", message: "إدارة الأقسام للأدمن/IT بس." }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!Number.isFinite(id)) {
    return NextResponse.json({ ok: false, error: "id required" }, { status: 400 });
  }
  const { error } = await supabase.from("departments").delete().eq("id", id);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
