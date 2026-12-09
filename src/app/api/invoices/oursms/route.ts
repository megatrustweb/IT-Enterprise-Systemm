import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// OurSMS purchase ledger. The table `oursms_purchases` and the `oursms-invoices`
// storage bucket used to be written straight from the browser with the public
// anon key. They are server-only now: every read and write goes through this
// route behind the signed session, and the service-role key does the work.
const BUCKET = "oursms-invoices";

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
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not configured" },
      { status: 500 },
    );
  }
  const { data, error } = await supabase
    .from("oursms_purchases")
    .select("*")
    .order("uploaded_at", { ascending: false });
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, purchases: data ?? [] });
}

export async function POST(req: NextRequest) {
  if (!readSession(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const supabase = serviceClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is not configured" },
      { status: 500 },
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Expected a multipart/form-data body" },
      { status: 400 },
    );
  }

  const points = Number(form.get("points_count"));
  const price = Number(form.get("price"));
  const file = form.get("file");

  if (!Number.isFinite(points) || points <= 0) {
    return NextResponse.json({ ok: false, error: "Invalid points count" }, { status: 400 });
  }
  if (!Number.isFinite(price) || price <= 0) {
    return NextResponse.json({ ok: false, error: "Invalid price" }, { status: 400 });
  }
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ ok: false, error: "Invoice file is required" }, { status: 400 });
  }

  const now = new Date();
  const safeFileName = file.name.replace(/[^\w.\-]+/g, "_");
  const storagePath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${Date.now()}-${safeFileName}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  const upload = await supabase.storage.from(BUCKET).upload(storagePath, bytes, {
    cacheControl: "3600",
    upsert: false,
    contentType: file.type || undefined,
  });
  if (upload.error) {
    return NextResponse.json(
      { ok: false, error: `storage: ${upload.error.message}` },
      { status: 500 },
    );
  }

  const {
    data: { publicUrl },
  } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);

  const payload = {
    points_count: points,
    price,
    invoice_file_name: file.name,
    invoice_file_url: publicUrl,
    storage_path: storagePath,
    file_type: file.type || null,
    size: file.size,
    uploaded_at: now.toISOString(),
  };

  const { data, error } = await supabase
    .from("oursms_purchases")
    .insert(payload)
    .select("*")
    .single();
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, purchase: data });
}
