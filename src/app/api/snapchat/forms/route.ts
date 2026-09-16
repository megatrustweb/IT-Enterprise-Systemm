import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { linkSnapForm, listSnapForms, snapStatus } from "@/lib/snapchat-leads";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BRANDS = new Set(["birdie", "melsya"]);

/** GET — admin-only: connection status, recent leads, and (if connected) every lead form. */
export async function GET(request: NextRequest) {
  if (readSession(request)?.r !== "admin") {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const status = await snapStatus();
  if (!status.connected) return NextResponse.json({ ok: true, ...status, forms: [] });
  try {
    const forms = await listSnapForms();
    return NextResponse.json({ ok: true, ...status, forms });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load Snapchat forms";
    return NextResponse.json({ ok: true, ...status, forms: [], forms_error: message });
  }
}

/** POST { form_id, form_name, ad_account_id, brand } — admin-only: register our webhook on a form. */
export async function POST(request: NextRequest) {
  if (readSession(request)?.r !== "admin") {
    return NextResponse.json({ ok: false, message: "admin only" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as {
    form_id?: string;
    form_name?: string;
    ad_account_id?: string;
    brand?: string;
  } | null;
  const brand = String(body?.brand || "").toLowerCase();
  if (!body?.form_id || !BRANDS.has(brand)) {
    return NextResponse.json({ ok: false, message: "form_id and a valid brand are required" }, { status: 400 });
  }
  try {
    const link = await linkSnapForm({
      form_id: body.form_id,
      form_name: String(body.form_name || body.form_id),
      ad_account_id: String(body.ad_account_id || ""),
      brand,
    });
    return NextResponse.json({ ok: true, link });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to link form";
    return NextResponse.json({ ok: false, message }, { status: 502 });
  }
}
