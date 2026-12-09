import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Name.com domains + invoices. `namecom_domains`, `namecom_invoices` and the
// `namecom-invoices` bucket are server-only now — reached only through this
// route behind the signed session, with the service-role key.
const BUCKET = "namecom-invoices";
const DOMAIN_COLS = "id, domain_name, domain_price, next_renewal_at, created_at";
const INVOICE_COLS = "id, domain_id, file_name, file_url, storage_path, size, uploaded_at";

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
  const [domainsResult, invoicesResult] = await Promise.all([
    supabase.from("namecom_domains").select(DOMAIN_COLS).order("created_at", { ascending: false }),
    supabase.from("namecom_invoices").select(INVOICE_COLS).order("uploaded_at", { ascending: false }),
  ]);
  if (domainsResult.error || invoicesResult.error) {
    return NextResponse.json(
      { ok: false, error: domainsResult.error?.message || invoicesResult.error?.message },
      { status: 500 },
    );
  }
  return NextResponse.json({
    ok: true,
    domains: domainsResult.data ?? [],
    invoices: invoicesResult.data ?? [],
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

  // ---- add a domain (JSON) ----
  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => null);
    if (!body || body.action !== "addDomain") {
      return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
    }
    const domain_name = String(body.domain_name || "").trim();
    const domain_price = Number(body.domain_price);
    const next_renewal_at = String(body.next_renewal_at || "").trim();
    if (!domain_name || !Number.isFinite(domain_price) || !next_renewal_at) {
      return NextResponse.json({ ok: false, error: "Invalid domain fields" }, { status: 400 });
    }
    const { data, error } = await supabase
      .from("namecom_domains")
      .insert({ domain_name, domain_price, next_renewal_at })
      .select(DOMAIN_COLS)
      .single();
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true, domain: data });
  }

  // ---- add an invoice (multipart, with file) ----
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Expected JSON or multipart body" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, error: "PDF invoice is required" }, { status: 400 });
  }
  if (file.type && file.type !== "application/pdf") {
    return NextResponse.json({ ok: false, error: "Only PDF invoices are allowed" }, { status: 400 });
  }
  const domainIdRaw = String(form.get("domain_id") || "").trim();
  const domainId = domainIdRaw ? domainIdRaw : null;
  const safeFileName = file.name.replace(/[^\w.\-]+/g, "_");
  const storagePath = `${domainId || "general"}/${Date.now()}-${safeFileName}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  const upload = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
    upsert: true,
    contentType: file.type || "application/pdf",
  });
  if (upload.error) {
    return NextResponse.json({ ok: false, error: `storage: ${upload.error.message}` }, { status: 500 });
  }
  const {
    data: { publicUrl },
  } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
  const { data, error } = await supabase
    .from("namecom_invoices")
    .insert({
      domain_id: domainId,
      file_name: file.name,
      file_url: publicUrl,
      storage_path: storagePath,
      size: file.size,
      uploaded_at: new Date().toISOString(),
    })
    .select(INVOICE_COLS)
    .single();
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, invoice: data });
}
