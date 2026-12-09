import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// IT support tickets. The it_tickets table is server-only now; the support
// page talks to this route (signed session) instead of hitting Supabase with
// the public anon key. A caller must be able to reach the support desk (admin /
// it_staff pass automatically). Deletes keep going through /api/it/tickets/[id]
// (which already enforces the it.tickets.delete capability). Writes are
// column-allow-listed (no id/created_at/unknown-column injection).
const IT_TICKET_PAGES = ["/dashboard/support"];

const WRITABLE = [
  "employee_id",
  "device_type",
  "issue_type",
  "common_issue",
  "notes",
  "status",
  "assigned_to",
  "target_resolution_time",
  "delay_reason",
  "delay_until",
  "resolution_report",
  "issue_detail",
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
  if (!(await canAccessAny(session, IT_TICKET_PAGES))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const employeeId = new URL(req.url).searchParams.get("employee_id");
  let query = supabase.from("it_tickets").select("*").order("created_at", { ascending: false });
  if (employeeId) {
    query = query.eq("employee_id", Number(employeeId));
  }
  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, tickets: data ?? [] });
}

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!(await canAccessAny(session, IT_TICKET_PAGES))) {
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
    const { data, error } = await supabase.from("it_tickets").insert(payload).select("*").single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, ticket: data });
  }

  if (action === "update") {
    const id = Number(body.id);
    const payload = pick(body?.payload, WRITABLE);
    if (!Number.isFinite(id) || !Object.keys(payload).length) {
      return NextResponse.json({ ok: false, error: "id and payload required" }, { status: 400 });
    }
    const { data, error } = await supabase
      .from("it_tickets")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, ticket: data });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}
