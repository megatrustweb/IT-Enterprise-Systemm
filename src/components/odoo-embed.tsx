"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Embeds an Odoo backend page and auto-logs the current user into Odoo as
 * themselves (SSO): it fetches a signed one-time URL from /api/odoo/embed-url,
 * so support/moderation/call-center agents never see the Odoo login screen.
 *
 * The frame may use the microphone (and play audio without a click): the Odoo
 * phone lives inside it, and a cross-origin frame gets neither unless the page
 * that embeds it says so here.
 *
 * Odoo opens in the page's language (Arabic page -> Arabic Odoo). Switching the
 * page's language reloads the frame in the new one.
 */
export function OdooEmbed({
  path,
  title,
  note,
  height = "80vh",
}: {
  path: string;
  title: string;
  note?: string;
  height?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const { language } = useLanguage();

  useEffect(() => {
    let alive = true;
    fetch(`/api/odoo/embed-url?path=${encodeURIComponent(path)}&lang=${encodeURIComponent(String(language || ""))}`)
      .then((r) => r.json())
      .then((j) => { if (alive && j.ok && j.url) setUrl(j.url); })
      .catch(() => {});
    return () => { alive = false; };
  }, [path, language]);

  return (
    <div className="space-y-2">
      {note && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-violet-200 bg-violet-50/70 px-4 py-2.5">
          <p className="text-xs font-bold text-slate-600">{note}</p>
          {url && (
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-violet-200 bg-white px-3 py-1.5 text-xs font-black text-violet-700 hover:border-violet-300">
              <ExternalLink className="h-3.5 w-3.5" />فتح في تبويب
            </a>
          )}
        </div>
      )}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {url ? (
          <iframe src={url} title={title} className="w-full" style={{ height, border: 0 }} allow="microphone; autoplay; clipboard-read; clipboard-write; fullscreen" />
        ) : (
          <div className="flex items-center justify-center text-slate-400" style={{ height }}>
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        )}
      </div>
    </div>
  );
}
