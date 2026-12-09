import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { sessionCanAccessPage } from "@/lib/rbac";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Disbursement requests. The disbursement_requests table is server-only now;
// the browser talks to this route (signed session) instead of the public anon
// key. Authorization mirrors the UI it backs (dashboard/assets → disbursement
// tab): reading/creating needs access to that page; approve/reject/delete is
// admin-only. `status` and other server-controlled columns are never taken from
// the client (no self-approval, no mass assignment).
const ASSETS_PAGE = "/dashboard/assets";

// Columns a creator is allowed to set. Everything else (id, status, created_at,
// updated_at) is assigned by the server.
const CREATE_COLUMNS = [
  "disbursement_type",
  "applicant_name",
  "job_title",
  "manager_name",
  "amount_number",
  "amount_words",
  "description",
  "beneficiary_scope",
  "beneficiary_employee_id",
  "beneficiary_department_id",
  "beneficiary_name",
  "beneficiary_department",
  "currency",
] as const;

// Beneficiary columns are absent on older DBs; the insert falls back to the base
// subset if they trigger an error (mirrors the page's extended→base fallback).
const BENEFICIARY_COLUMNS = new Set<string>([
  "beneficiary_scope",
  "beneficiary_employee_id",
  "beneficiary_department_id",
  "beneficiary_name",
  "beneficiary_department",
]);

const ALLOWED_STATUS = new Set<string>(["Pending", "Approved", "Rejected"]);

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
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const url = new URL(req.url);
  const resource = url.searchParams.get("resource") || "list";

  if (resource === "approved") {
    // Lightweight approved-count badge shown in the shell for every signed-in
    // user — intentionally stays open to any session (no sensitive columns).
    const limit = Number(url.searchParams.get("limit")) || 20;
    const { data, error } = await supabase
      .from("disbursement_requests")
      .select("id, applicant_name, amount_number, created_at")
      .eq("status", "Approved")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, requests: data ?? [] });
  }

  // The full list is management data — gate it to the page's audience.
  if (!(await sessionCanAccessPage(session, ASSETS_PAGE))) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const { data, error } = await supabase
    .from("disbursement_requests")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, requests: data ?? [] });
}

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const body = await req.json().catch(() => null);
  const action = body?.action;
  const isAdmin = String(session.r || "").toLowerCase() === "admin";

  if (action === "create") {
    if (!(await sessionCanAccessPage(session, ASSETS_PAGE))) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }
    const clean = pick(body?.payload, CREATE_COLUMNS);
    if (!Object.keys(clean).length) {
      return NextResponse.json({ ok: false, error: "payload required" }, { status: 400 });
    }
    // Server-controlled: a new request always starts Pending; approval is a
    // separate admin-only action.
    clean.status = "Pending";

    let { error } = await supabase.from("disbursement_requests").insert([clean]);
    if (error) {
      // Older DBs lack the beneficiary columns → retry with the base subset.
      const base: Record<string, unknown> = {};
      for (const k of Object.keys(clean)) {
        if (!BENEFICIARY_COLUMNS.has(k)) base[k] = clean[k];
      }
      const retry = await supabase.from("disbursement_requests").insert([base]);
      error = retry.error;
    }
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "updateStatus") {
    if (!isAdmin) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }
    const id = body.id;
    const status = String(body.status || "");
    if (!id || !ALLOWED_STATUS.has(status)) {
      return NextResponse.json({ ok: false, error: "id and valid status required" }, { status: 400 });
    }
    const { error } = await supabase.from("disbursement_requests").update({ status }).eq("id", id);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "delete") {
    if (!isAdmin) {
      return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
    }
    const id = body.id;
    if (!id) return NextResponse.json({ ok: false, error: "id required" }, { status: 400 });
    const { error } = await supabase.from("disbursement_requests").delete().eq("id", id);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}
