"use client";

import { useState } from "react";
import { Download, FileText, ImageOff, Loader2, X } from "lucide-react";

/**
 * Renders a WhatsApp attachment inside a chat bubble so the agent never has to
 * open WhatsApp to see what the customer sent.
 *
 * Bytes come from /api/whatsapp/media/<wa_message_id>, which re-applies the same
 * access rules as the inbox. Media older than WhatsApp's retention window was
 * never captured and answers 410 — shown as an explicit "expired" note rather
 * than a broken image, so the agent knows it is gone and not merely loading.
 */

export type MessageMedia = {
  kind?: string;
  mimetype?: string;
  filename?: string;
  size?: number;
  voice?: boolean;
  stored?: boolean;
};

type Props = {
  waMessageId: string | null | undefined;
  media: MessageMedia;
  caption?: string;
  outbound: boolean;
  isAr: boolean;
};

function prettySize(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function WhatsAppMessageMedia({ waMessageId, media, caption, outbound, isAr }: Props) {
  const [expired, setExpired] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const t = (ar: string, en: string) => (isAr ? ar : en);

  if (!waMessageId) return null;

  const kind = (media.kind || "").toLowerCase();
  const mime = (media.mimetype || "").toLowerCase();
  const base = `/api/whatsapp/media/${encodeURIComponent(waMessageId)}`;
  // On the night of 2026-11-19 SVGs were briefly answered as downloads, and media answers are
  // cached for a year: SVGs get a new URL so every browser fetches the answer that shows them.
  const isSvg = mime.startsWith("image/svg");
  const src = isSvg ? `${base}?v=2` : base;
  const downloadHref = isSvg ? `${base}?v=2&download=1` : `${base}?download=1`;

  const isImage = kind === "image" || kind === "sticker" || mime.startsWith("image/");
  const isVideo = kind === "video" || mime.startsWith("video/");
  const isAudio = kind === "audio" || mime.startsWith("audio/");

  if (expired) {
    return (
      <div className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold ${
        outbound ? "bg-violet-500/40 text-violet-50" : "bg-slate-100 text-slate-500"
      }`}>
        <ImageOff className="h-3.5 w-3.5 shrink-0" />
        <span>{t("المرفق لم يعد متاحاً على واتساب", "Attachment no longer available on WhatsApp")}</span>
      </div>
    );
  }

  if (isImage) {
    return (
      <>
        <button type="button" onClick={() => setLightbox(true)} className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={caption || t("صورة", "image")}
            loading="lazy"
            onError={() => setExpired(true)}
            className={`max-h-72 w-auto max-w-full cursor-zoom-in rounded-xl object-contain ${
              kind === "sticker" ? "max-h-32 bg-transparent" : "bg-black/5"
            }`}
          />
        </button>
        {caption && <p className="mt-1.5 whitespace-pre-wrap text-sm font-medium leading-6">{caption}</p>}

        {lightbox && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 p-4"
            onClick={() => setLightbox(false)}
          >
            <button
              type="button"
              className="absolute end-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
              onClick={() => setLightbox(false)}
              aria-label={t("إغلاق", "Close")}
            >
              <X className="h-5 w-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={caption || ""}
              className="max-h-full max-w-full rounded-lg object-contain"
              onClick={(e) => e.stopPropagation()}
            />
            <a
              href={downloadHref}
              download
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-5 start-1/2 -translate-x-1/2 rounded-full bg-white/90 px-4 py-2 text-xs font-black text-slate-900 hover:bg-white"
            >
              {t("تحميل", "Download")}
            </a>
          </div>
        )}
      </>
    );
  }

  if (isVideo) {
    return (
      <>
        <video
          controls
          preload="metadata"
          src={src}
          onError={() => setExpired(true)}
          className="max-h-72 w-full max-w-[320px] rounded-xl bg-black"
        />
        {caption && <p className="mt-1.5 whitespace-pre-wrap text-sm font-medium leading-6">{caption}</p>}
      </>
    );
  }

  if (isAudio) {
    return (
      <div className="min-w-[220px]">
        <audio
          controls
          preload="metadata"
          src={src}
          onError={() => setExpired(true)}
          className="h-9 w-full max-w-[260px]"
        />
        {media.voice && (
          <p className={`mt-0.5 text-[10px] font-bold ${outbound ? "text-violet-200" : "text-slate-400"}`}>
            {t("رسالة صوتية", "Voice note")}
          </p>
        )}
      </div>
    );
  }

  // Documents and anything else: a download row with the real filename.
  return (
    <>
      <a
        href={downloadHref}
        download
        className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition ${
          outbound ? "bg-violet-500/40 hover:bg-violet-500/60" : "bg-slate-100 hover:bg-slate-200"
        }`}
      >
        <FileText className={`h-6 w-6 shrink-0 ${outbound ? "text-violet-100" : "text-slate-500"}`} />
        <span className="min-w-0 flex-1">
          <span className={`block truncate text-xs font-bold ${outbound ? "text-white" : "text-slate-800"}`}>
            {media.filename || t("ملف", "File")}
          </span>
          <span className={`block text-[10px] font-semibold ${outbound ? "text-violet-200" : "text-slate-500"}`}>
            {prettySize(media.size) || (media.mimetype || "").split("/").pop()?.toUpperCase()}
          </span>
        </span>
        <Download className={`h-4 w-4 shrink-0 ${outbound ? "text-violet-100" : "text-slate-500"}`} />
      </a>
      {caption && <p className="mt-1.5 whitespace-pre-wrap text-sm font-medium leading-6">{caption}</p>}
    </>
  );
}

export function MediaPending({ isAr }: { isAr: boolean }) {
  return (
    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
      <Loader2 className="h-3 w-3 animate-spin" />
      {isAr ? "جارٍ تحميل المرفق…" : "Fetching attachment…"}
    </span>
  );
}
