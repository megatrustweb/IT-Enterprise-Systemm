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
 * The media type comes from the sender's phone (or from whoever posted the file), so
 * it decides nothing on its own: served inline on this origin with the viewer's
 * cookie, an HTML or SVG "attachment" would run its script as the agent. Only these
 * are ever shown inline. Everything else — HTML, XML, PDF, any other document,
 * an unknown or malformed type — is sent as application/octet-stream, as a download.
 *
 * SVG is shown inline too (the owner needs it, 2026-11-20: customers send logos and
 * designs as SVG). An <img> never runs an SVG's script, and when the URL itself is
 * opened as a page, CSP_INLINE_SVG below keeps every script, form, pop-up and outside
 * load off and gives the page an opaque origin, so nothing in the file can act as the agent.
 */
const INLINE_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/svg+xml"]);
const TOKEN = "[a-z0-9!#$&^_.+-]+";
const MEDIA_TYPE = new RegExp(`^(${TOKEN}/${TOKEN})((?:\\s*;\\s*${TOKEN}=(?:${TOKEN}|"[^"\\\\\\u0000-\\u001f\\u007f]*"))*)\\s*$`, "i");

/** The Content-Type to send when this type may be shown inline, or null when it may not. */
function inlineContentType(declared: string | null | undefined): string | null {
  const m = MEDIA_TYPE.exec(String(declared || "").trim());
  if (!m) return null;
  const essence = m[1].toLowerCase();
  const inline = INLINE_IMAGE_TYPES.has(essence) || essence.startsWith("audio/") || essence.startsWith("video/");
  // Parameters such as "; codecs=opus" stay as they came; they are well-formed here.
  return inline ? essence + m[2] : null;
}

/**
 * Every media response carries a sandbox CSP in case a browser ever renders it as a
 * page: no script, form, plugin or pop-up. A download gets nothing more (and an opaque
 * origin). The inline image, audio and video types keep what the browser's own viewer
 * needs when the URL is opened in a tab: the file itself, the viewer's inline styles,
 * and the app origin (allow-same-origin, still without allow-scripts). Checked in
 * headless Chrome: under a plain `sandbox` the image shows, but the video and voice-note
 * viewer's fetch of its own file is refused by CORS (opaque origin) and never plays.
 */
const CSP_ATTACHMENT = "sandbox; default-src 'none'";
/** SVG opened as a page: drawn, with its own inline styles and data: images/fonts, and nothing else. */
const CSP_INLINE_SVG = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
const CSP_INLINE_MEDIA =
  "sandbox allow-same-origin; default-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'unsafe-inline'";

/**
 * A filename for Content-Disposition: the last path segment of the given name, without
 * control or text-direction characters (an override can make "x.html" read as
 * "lmth.x") or the few no system accepts, at most 150 characters, with the stored
 * file's extension added when it has none. Sent as an ASCII fallback plus the exact
 * UTF-8 name (RFC 6266), so Arabic names arrive intact.
 */
function contentDisposition(kind: "inline" | "attachment", requested: string, stored: string): string {
  // A lone surrogate (broken UTF-16 in the sender's name) would make encodeURIComponent throw.
  const wellFormed = (value: string) =>
    Array.from(value).filter((ch) => ch.length > 1 || ch.charCodeAt(0) < 0xd800 || ch.charCodeAt(0) > 0xdfff).join("");
  const clean = (value: string) =>
    wellFormed(value.split(/[\\/]/).pop() || "")
      .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/["*:<>?|]/g, "_")
      .replace(/\s+/g, " ")
      .replace(/^[\s.]+|[\s.]+$/g, "");
  let name = clean(String(requested || ""));
  const storedName = clean(stored) || "whatsapp-media";
  const storedExt = /\.([a-z0-9]{1,10})$/i.exec(storedName)?.[1] || "";
  if (!name) name = storedName;
  if (!/\.[a-z0-9]{1,10}$/i.test(name) && storedExt && storedExt.toLowerCase() !== "bin") name = `${name}.${storedExt}`;
  const chars = Array.from(name);
  if (chars.length > 150) {
    const ext = /\.[a-z0-9]{1,10}$/i.exec(name)?.[0] || "";
    name = chars.slice(0, 150 - ext.length).join("") + ext;
  }
  const ascii = name.replace(/[^\x20-\x7e]|[%\\]/g, "_");
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${utf8}`;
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
    headers: {
      "Cache-Control": "no-store, must-revalidate",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": CSP_ATTACHMENT,
    },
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
    .select("id, customer_phone, direction, raw_payload")
    .eq("wa_message_id", waMessageId)
    .limit(1)
    .maybeSingle();

  if (!message) return miss(404, "Not found");

  const raw = (message.raw_payload || {}) as {
    source?: string;
    instance?: string;
    sales_reply?: boolean;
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
    const session = readSession(request);
    // A file a sales agent sent through the support line (manual-send marks it,
    // from the verified session) belongs to the sales thread, where the history
    // route shows it too.
    const salesReplyFile =
      Boolean(session) && message.direction === "outbound" && raw.sales_reply === true;
    if (!tokenMatchesFile && !salesReplyFile && !canReadSupport(session)) {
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
  // Inline only for the image, audio and video types above; anything else downloads.
  const inlineType = inlineContentType(raw.media?.mimetype || stored.mimetype);

  return new NextResponse(new Uint8Array(file), {
    headers: {
      "Content-Type": inlineType ?? "application/octet-stream",
      "Content-Length": String(stored.size),
      // Immutable: a WhatsApp message id always points at the same bytes.
      "Cache-Control": "private, max-age=31536000, immutable",
      "Content-Disposition": contentDisposition(inlineType && !download ? "inline" : "attachment", filename, stored.filename),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": !inlineType
        ? CSP_ATTACHMENT
        : inlineType.toLowerCase().startsWith("image/svg+xml")
          ? CSP_INLINE_SVG
          : CSP_INLINE_MEDIA,
    },
  });
}
