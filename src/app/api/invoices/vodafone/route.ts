import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Vodafone business-bill ledger. vodafone_lines / vodafone_monthly_billing /
// vodafone_monthly_invoices and the vodafone-invoices bucket are server-only
// now; the browser talks to this route (signed session) instead of hitting
// Supabase with the public anon key. The page keeps its orchestration; this
// route mirrors each raw query with the service-role key.
const BUCKET = "vodafone-invoices";
const BILLING_SELECT = "*, vodafone_lines(*)";
const BILLING_CONFLICT = "billing_year,billing_month,employee_id,line_id";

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
  const url = new URL(req.url);
  const resource = url.searchParams.get("resource") || "ledger";

  if (resource === "relations") {
    const [employeesResult, linesResult] = await Promise.all([
      supabase.from("employees").select("id, full_name, job_title").order("full_name"),
      supabase.from("vodafone_lines").select("*"),
    ]);
    if (employeesResult.error || linesResult.error) {
      return NextResponse.json(
        { ok: false, error: employeesResult.error?.message || linesResult.error?.message },
        { status: 500 },
      );
    }
    return NextResponse.json({
      ok: true,
      employees: employeesResult.data ?? [],
      lines: linesResult.data ?? [],
    });
  }

  if (resource === "employee-lines") {
    const employeeId = url.searchParams.get("employee_id");
    if (!employeeId) {
      return NextResponse.json({ ok: false, error: "employee_id required" }, { status: 400 });
    }
    const { data, error } = await supabase
      .from("vodafone_lines")
      .select("id, phone_number, package_type, package_price")
      .eq("employee_id", Number(employeeId));
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, lines: data ?? [] });
  }

  if (resource === "latest") {
    const { data, error } = await supabase
      .from("vodafone_monthly_billing")
      .select("billing_year, billing_month")
      .order("billing_year", { ascending: false })
      .order("billing_month", { ascending: false })
      .limit(1);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, latest: data?.[0] ?? null });
  }

  // resource === "ledger"
  const year = Number(url.searchParams.get("year"));
  const month = Number(url.searchParams.get("month"));
  if (!Number.isFinite(year) || !Number.isFinite(month)) {
    return NextResponse.json({ ok: false, error: "year/month required" }, { status: 400 });
  }
  const [ledgerResult, invoiceResult] = await Promise.all([
    supabase.from("vodafone_monthly_billing").select(BILLING_SELECT).eq("billing_year", year).eq("billing_month", month),
    supabase.from("vodafone_monthly_invoices").select("*").eq("billing_year", year).eq("billing_month", month).maybeSingle(),
  ]);
  if (ledgerResult.error) {
    return NextResponse.json({ ok: false, error: ledgerResult.error.message }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    rows: ledgerResult.data ?? [],
    invoice: invoiceResult.error ? null : invoiceResult.data ?? null,
  });
}

export async function POST(req: NextRequest) {
  if (!readSession(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  const contentType = req.headers.get("content-type") || "";

  // ---- official invoice upload (multipart) ----
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const year = Number(form.get("billing_year"));
    const month = Number(form.get("billing_month"));
    const file = form.get("file");
    if (!Number.isFinite(year) || !Number.isFinite(month)) {
      return NextResponse.json({ ok: false, error: "billing_year/month required" }, { status: 400 });
    }
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ ok: false, error: "invoice file required" }, { status: 400 });
    }
    const path = `${year}/${String(month).padStart(2, "0")}/invoice.pdf`;
    const bytes = Buffer.from(await file.arrayBuffer());
    const upload = await supabase.storage.from(BUCKET).upload(path, bytes, {
      contentType: file.type || "application/pdf",
      upsert: true,
    });
    if (upload.error) {
      return NextResponse.json({ ok: false, error: `storage: ${upload.error.message}` }, { status: 500 });
    }
    const {
      data: { publicUrl },
    } = supabase.storage.from(BUCKET).getPublicUrl(path);
    const { data, error } = await supabase
      .from("vodafone_monthly_invoices")
      .upsert(
        { billing_year: year, billing_month: month, file_url: publicUrl, storage_path: path },
        { onConflict: "billing_year,billing_month" },
      )
      .select("*")
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, invoice: data });
  }

  const body = await req.json().catch(() => null);
  const action = body?.action;

  if (action === "upsertBilling") {
    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (!rows.length) return NextResponse.json({ ok: false, error: "no rows" }, { status: 400 });
    const { data, error } = await supabase
      .from("vodafone_monthly_billing")
      .upsert(rows, { onConflict: BILLING_CONFLICT })
      .select(BILLING_SELECT);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, rows: data ?? [] });
  }

  if (action === "saveRow") {
    const payload = body.payload;
    if (!payload) return NextResponse.json({ ok: false, error: "payload required" }, { status: 400 });
    const query = body.id
      ? supabase.from("vodafone_monthly_billing").update(payload).eq("id", body.id)
      : supabase.from("vodafone_monthly_billing").upsert(payload, { onConflict: BILLING_CONFLICT });
    const { data, error } = await query.select("*").single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, row: data });
  }

  if (action === "saveLine") {
    const line = body.line || {};
    if (body.id) {
      const { error } = await supabase.from("vodafone_lines").update(line).eq("id", body.id);
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      return NextResponse.json({ ok: true, id: body.id });
    }
    const { data, error } = await supabase.from("vodafone_lines").insert(line).select("*").single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, line: data });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}
