import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "avatars";
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function publicUrl(path: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "");
  return `${base}/storage/v1/object/public/${BUCKET}/${path}`;
}

/**
 * POST /api/account/avatar   { imageBase64, mimeType }
 * DELETE /api/account/avatar
 *
 * An employee sets or clears their OWN picture. The username comes from the
 * signed session, never from the request body.
 *
 * The file is stored under the username, so re-uploading replaces the previous
 * one instead of leaving orphans behind, and a cache-busting query is appended to
 * the saved URL — the path never changes, so without it browsers would keep
 * showing the old face for as long as it stays cached.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = String(session.u).toLowerCase();

  const body = (await req.json().catch(() => null)) as
    | { imageBase64?: string; mimeType?: string }
    | null;

  const mime = String(body?.mimeType || "").toLowerCase();
  const b64 = String(body?.imageBase64 || "");

  if (!b64 || !mime) {
    return NextResponse.json({ ok: false, error: "missing", message: "اختر صورة." }, { status: 400 });
  }
  if (!ALLOWED.has(mime)) {
    return NextResponse.json(
      { ok: false, error: "unsupported_type", message: "الصورة لازم تكون JPG أو PNG أو WEBP." },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(b64, "base64");
  if (!buffer.length) {
    return NextResponse.json({ ok: false, error: "empty", message: "الملف فاضى." }, { status: 400 });
  }
  if (buffer.length > MAX_BYTES) {
    return NextResponse.json(
      { ok: false, error: "too_large", message: "أقصى حجم للصورة 2 ميجا." },
      { status: 413 },
    );
  }

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  const path = `${me}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .upload(path, buffer, { contentType: mime, upsert: true });

  if (uploadError) {
    return NextResponse.json({ ok: false, error: uploadError.message }, { status: 500 });
  }

  const url = `${publicUrl(path)}?v=${Date.now()}`;
  const { error: saveError } = await supabase
    .from("employees")
    .update({ avatar_url: url })
    .eq("username", me);

  if (saveError) {
    return NextResponse.json({ ok: false, error: saveError.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, avatar_url: url });
}

export async function DELETE(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const me = String(session.u).toLowerCase();

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  // Remove every extension we might have written, since the type can change
  // between uploads and the old file would otherwise linger.
  await supabase.storage.from(BUCKET).remove([`${me}.jpg`, `${me}.png`, `${me}.webp`]);
  const { error } = await supabase.from("employees").update({ avatar_url: null }).eq("username", me);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, avatar_url: null });
}
