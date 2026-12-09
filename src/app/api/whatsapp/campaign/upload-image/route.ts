import { NextRequest, NextResponse } from "next/server";
import { readSession } from "@/lib/session";
import { resolveWhatsAppSend } from "@/lib/whatsapp-send";
import { uploadCloudMedia } from "@/lib/whatsapp-cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/campaign/upload-image  (multipart: file, brand?)
 *
 * Upload ONE carousel-card image to Meta on the brand's Cloud number and return a
 * reusable media id. The campaign stores that id per card; the processor sends it
 * as the card's image header. Image only, ≤5MB (Meta's template-media ceiling).
 * Session-gated by the middleware floor; re-checked here.
 */
const MAX_BYTES = 5 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "expected multipart form-data" }, { status: 400 });
  }
  const file = form.get("file");
  const brand = String(form.get("brand") || "birdie").toLowerCase();
  if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "file is required" }, { status: 400 });

  const mime = file.type || "image/jpeg";
  if (!mime.startsWith("image/")) return NextResponse.json({ ok: false, error: "image files only" }, { status: 400 });
  const buffer = Buffer.from(await file.arrayBuffer());
  if (!buffer.length) return NextResponse.json({ ok: false, error: "empty file" }, { status: 400 });
  if (buffer.length > MAX_BYTES)
    return NextResponse.json({ ok: false, error: "image too large (max 5MB)" }, { status: 413 });

  // The card image must be uploaded to the SAME number the campaign sends from.
  const target = await resolveWhatsAppSend(brand);
  if (!target || target.provider !== "cloud") {
    return NextResponse.json(
      { ok: false, error: "No official Cloud number for this brand — carousel needs the Cloud API." },
      { status: 503 },
    );
  }

  const up = await uploadCloudMedia(target.routeId, buffer, mime, file.name || "card.jpg");
  if (!up.id) return NextResponse.json({ ok: false, error: up.error || "media upload failed" }, { status: 502 });

  return NextResponse.json({ ok: true, id: up.id, mime });
}
