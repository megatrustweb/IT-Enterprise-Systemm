import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession, canReadSupport } from "@/lib/session";
import { isSupportInstance } from "@/lib/whatsapp-support";
import { verifyEmbedToken } from "@/lib/wa-embed-token";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { fetchEvolutionMedia } from "@/lib/whatsapp-evolution";
import { downloadCloudMedia } from "@/lib/whatsapp-cloud";
import { getCloudNumberByKey } from "@/lib/whatsapp-cloud-numbers-db";
import {
  findStoredMedia,
  storeMedia,
  isSafeMediaId,
  extensionForMime,
} from "@/lib/whatsapp-media-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * A miss must never be cached.
 *
 * 404 and 410 are both cacheable by default, and the success path below asks for
 * a year of immutable caching — so a browser that asked for an attachment before
 * it had been downloaded would keep showing "no longer available" forever, even
 * once the file was sitting on disk. That is exactly what happened to the media
 * imported from respond.io: agents opened the threads while the upload was still
 * running, and the dead answer stuck.
 */
function miss(status: number, body: string) {
  return new NextResponse(body, {
    status,
    headers: { "Cache-Control": "no-store, must-revalidate" },
  });
}

/**
 * GET /api/whatsapp/media/<waMessageId>
 *
 * Streams a WhatsApp attachment (image, video, voice note, document) so the agent
 * can work entirely inside the system instead of opening WhatsApp.
 *
 * Media inherits the privacy of the conversation it belongs to: a file that
 * arrived on the support line is served only to someone the session says may read
 * that line. Everything is answered with 404 rather than 403 — a "forbidden" would
 * confirm the attachment exists.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ waMessageId: string }> },
) {
  const { waMessageId } = await params;

  if (!isSafeMediaId(waMessageId)) {
    return miss(404, "Not found");
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) return miss(500, "Not configured");

  const { data: message } = await supabase
    .from("whatsapp_messages")
    .select("id, customer_phone, raw_payload")
    .eq("wa_message_id", waMessageId)
    .limit(1)
    .maybeSingle();

  if (!message) return miss(404, "Not found");

  const raw = (message.raw_payload || {}) as {
    source?: string;
    instance?: string;
    media?: { mimetype?: string; filename?: string; kind?: string; cloud_media_id?: string };
  };
  const instance = String(raw.instance || "").toLowerCase();
  if (!instance) return miss(404, "Not found");

  // ---- the same wall the inbox enforces, applied to the file itself ----
  // Support media is served to a session that may read the line, OR to an Odoo
  // embed carrying a valid token signed for THIS customer's phone (see
  // wa-embed-token) — so the ticket iframe can show images without a login.
  if (isSupportInstance(instance)) {
    const sp = request.nextUrl.searchParams;
    const authedPhone = verifyEmbedToken(sp.get("phone"), sp.get("exp"), sp.get("t"));
    const tokenMatchesFile =
      authedPhone &&
      normalizeWhatsAppPhone(authedPhone) ===
        normalizeWhatsAppPhone(String(message.customer_phone || ""));
    if (!tokenMatchesFile && !canReadSupport(readSession(request))) {
      return miss(404, "Not found");
    }
  }

  // 1) Already downloaded — the normal path.
  let stored = await findStoredMedia(instance, waMessageId);

  // 2) Not yet stored: pull it while WhatsApp still has it, and keep it.
  //    Cloud API media is fetched from Meta by its media id; Evolution media by the
  //    message id off its own store. The background webhook download is best-effort
  //    and can be dropped by the runtime — this on-demand path is the reliable one,
  //    and it also heals messages whose earlier download failed.
  if (!stored) {
    const cloudMediaId = raw.media?.cloud_media_id;
    if (raw.source === "cloud" && cloudMediaId) {
      // Which of our numbers this arrived on decides which token Meta accepts,
      // because the numbers are spread over more than one Meta business.
      const owning = await getCloudNumberByKey(instance).catch(() => null);
      const file = await downloadCloudMedia(cloudMediaId, owning?.phone_number_id);
      if (file) {
        await storeMedia(instance, waMessageId, extensionForMime(file.mime), file.buffer);
        stored = await findStoredMedia(instance, waMessageId);
      }
    } else {
      const fetched = await fetchEvolutionMedia(instance, waMessageId);
      if (fetched) {
        const buffer = Buffer.from(fetched.base64, "base64");
        await storeMedia(instance, waMessageId, extensionForMime(fetched.mimetype), buffer);
        stored = await findStoredMedia(instance, waMessageId);
      }
    }
  }

  // 3) Gone from WhatsApp and never captured — nothing to serve.
  if (!stored) return miss(410, "Media expired");

  const file = await import("fs").then((fs) => fs.promises.readFile(stored!.filePath));
  const download = request.nextUrl.searchParams.get("download") === "1";
  const filename = raw.media?.filename || stored.filename;

  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": raw.media?.mimetype || stored.mimetype,
      "Content-Length": String(stored.size),
      // Immutable: a WhatsApp message id always points at the same bytes.
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${encodeURIComponent(filename)}"`,
    },
  });
}
