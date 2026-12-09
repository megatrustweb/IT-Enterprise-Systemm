import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Adobe invoice ledger. `adobe_invoices` + the `adobe-invoices` bucket are
// server-only now: read/write go through this route behind the signed session,
// with the service-role key — not the browser's public anon key.
const BUCKET = "adobe-invoices";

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
  const { data, error } = await supabase
    .from("adobe_invoices")
    .select("*")
    .order("paid_at", { ascending: false });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, invoices: data ?? [] });
}

export async function POST(req: NextRequest) {
  if (!readSession(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "service role not configured" }, { status: 500 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Expected multipart/form-data" }, { status: 400 });
  }

  const str = (k: string) => String(form.get(k) ?? "").trim();
  const amountUsd = Number(form.get("amount_usd"));
  const file = form.get("file");

  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    return NextResponse.json({ ok: false, error: "Invoice value is required" }, { status: 400 });
  }
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, error: "PDF invoice is required" }, { status: 400 });
  }
  if (file.type && file.type !== "application/pdf") {
    return NextResponse.json({ ok: false, error: "Only PDF invoices are allowed" }, { status: 400 });
  }

  const accountId = str("account_id");
  const programId = str("program_id");
  const paidAt = str("paid_at");
  if (!accountId || !programId || !paidAt) {
    return NextResponse.json({ ok: false, error: "Missing account/program/date" }, { status: 400 });
  }

  const storagePath = `${accountId}/${programId}/${paidAt}-${file.name}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const upload = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
    contentType: "application/pdf",
    upsert: true,
  });
  if (upload.error) {
    return NextResponse.json({ ok: false, error: `storage: ${upload.error.message}` }, { status: 500 });
  }
  const {
    data: { publicUrl },
  } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);

  const payload = {
    account_id: accountId,
    account_name: str("account_name"),
    package_name: str("package_name"),
    program_id: programId,
    program_name: str("program_name"),
    billing_cycle: str("billing_cycle") || "monthly",
    paid_at: paidAt,
    next_due_at: str("next_due_at") || null,
    amount_usd: amountUsd,
    file_url: publicUrl,
    storage_path: storagePath,
  };

  const { data, error } = await supabase
    .from("adobe_invoices")
    .insert(payload)
    .select("*")
    .single();
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, invoice: data });
}
