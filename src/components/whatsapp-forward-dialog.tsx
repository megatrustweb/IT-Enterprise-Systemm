"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Forward, Loader2, Search, X } from "lucide-react";

/** WhatsApp lets one message go to at most five chats at a time. */
const MAX_TARGETS = 5;

export type ForwardCandidate = {
  phone: string;
  customer_name: string | null;
  last_message_at: string | null;
};

export type ForwardStatus = { state: "sending" | "ok" | "error"; error?: string };

/**
 * WhatsApp's "Forward": pick up to five chats on the same line and send them the
 * message (text, photo, video, file or voice note). The sending itself is the
 * caller's (it goes through the normal send route, with every rule that route
 * applies); this dialog chooses the chats and shows how each send went.
 */
export function ForwardDialog({
  preview,
  lineLabel,
  candidates,
  isAr,
  onForward,
  onClose,
}: {
  /** One line describing what is forwarded ("📷 Photo", the text, …). */
  preview: string;
  /** The line the chats are listed from, or null when it is not known. */
  lineLabel: string | null;
  candidates: ForwardCandidate[];
  isAr: boolean;
  /**
   * Send to these phones, reporting each one as it goes. Resolves with an error
   * that stopped everything (the file could not be read), or null.
   */
  onForward: (phones: string[], report: (phone: string, status: ForwardStatus) => void) => Promise<string | null>;
  onClose: () => void;
}) {
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<Record<string, ForwardStatus>>({});
  const [busy, setBusy] = useState(false);
  const [fatal, setFatal] = useState("");
  const done = !busy && Object.keys(status).length > 0;
  const allOk = done && selected.every((p) => status[p]?.state === "ok");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  // Everything went: close on its own, the way WhatsApp returns to the chat.
  useEffect(() => {
    if (!allOk) return;
    const id = window.setTimeout(onClose, 1300);
    return () => window.clearTimeout(id);
  }, [allOk, onClose]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? candidates.filter(
          (c) => c.phone.toLowerCase().includes(q) || (c.customer_name || "").toLowerCase().includes(q),
        )
      : candidates;
    return list.slice(0, 200);
  }, [candidates, query]);

  const byPhone = useMemo(() => new Map(candidates.map((c) => [c.phone, c])), [candidates]);

  const toggle = (phone: string) => {
    if (busy || done) return;
    setSelected((cur) =>
      cur.includes(phone) ? cur.filter((p) => p !== phone) : cur.length >= MAX_TARGETS ? cur : [...cur, phone],
    );
  };

  const send = async () => {
    if (!selected.length || busy) return;
    setBusy(true);
    setFatal("");
    setStatus({});
    const error = await onForward(selected, (phone, s) => setStatus((cur) => ({ ...cur, [phone]: s })));
    if (error) setFatal(error);
    setBusy(false);
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-900/40 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("تحويل الرسالة", "Forward message")}
        dir={isAr ? "rtl" : "ltr"}
        className="flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <Forward className="h-4 w-4 text-violet-600" />
          <p className="flex-1 text-sm font-black text-slate-900">{t("تحويل الرسالة", "Forward message")}</p>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label={t("قفل", "Close")}
            className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 border-b border-slate-100 px-4 py-3">
          <p className="truncate rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600" dir="auto">
            {preview}
          </p>
          <p className="text-[11px] font-bold text-slate-500">
            {lineLabel
              ? t(`لعملاء نفس الخط: ${lineLabel}`, `To customers on the same line: ${lineLabel}`)
              : t("لعملاء نفس القايمة", "To customers on this list")}
            {" · "}
            {t(`لحد ${MAX_TARGETS} محادثات`, `up to ${MAX_TARGETS} chats`)}
          </p>
          <div className="relative">
            <Search className={`pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 ${isAr ? "right-3" : "left-3"}`} />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              disabled={busy || done}
              placeholder={t("دوّر برقم أو اسم...", "Search a number or name...")}
              className={`w-full rounded-xl border border-slate-200 bg-slate-50 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-violet-300 focus:bg-white ${isAr ? "pr-9 pl-3" : "pl-9 pr-3"}`}
            />
          </div>
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((p) => {
                const c = byPhone.get(p);
                return (
                  <span key={p} className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-bold text-violet-700" dir="auto">
                    {c?.customer_name || p}
                    {!busy && !done && (
                      <button type="button" onClick={() => toggle(p)} aria-label={t("شيل", "Remove")} className="rounded-full hover:text-rose-600">
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
          )}
        </div>

        <div className="min-h-[120px] flex-1 overflow-y-auto">
          {shown.length === 0 ? (
            <p className="p-6 text-center text-sm font-semibold text-slate-400">
              {t("مفيش عملاء تانيين على نفس الخط", "No other customers on this line")}
            </p>
          ) : (
            shown.map((c) => {
              const on = selected.includes(c.phone);
              const s = status[c.phone];
              const full = !on && selected.length >= MAX_TARGETS;
              return (
                <button
                  key={c.phone}
                  type="button"
                  onClick={() => toggle(c.phone)}
                  disabled={full || busy || done}
                  className={`flex w-full items-center gap-3 border-b border-slate-50 px-4 py-2.5 text-start transition ${on ? "bg-violet-50" : "hover:bg-slate-50"} disabled:cursor-default ${full ? "opacity-40" : ""}`}
                >
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300"}`}>
                    {on ? <Check className="h-3 w-3" /> : null}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-black text-slate-900" dir="ltr">{c.customer_name || c.phone}</span>
                    {c.customer_name ? <span className="block truncate text-[11px] font-semibold text-slate-400" dir="ltr">{c.phone}</span> : null}
                    {s?.state === "error" && (
                      <span className="mt-0.5 block text-[11px] font-bold leading-snug text-rose-600" dir="auto">{s.error}</span>
                    )}
                  </span>
                  {s?.state === "sending" && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-violet-600" />}
                  {s?.state === "ok" && <Check className="h-4 w-4 shrink-0 text-emerald-600" />}
                  {s?.state === "error" && <X className="h-4 w-4 shrink-0 text-rose-600" />}
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-slate-100 px-4 py-3">
          <p className="flex-1 text-[11px] font-bold text-slate-500" dir="auto">
            {fatal ? (
              <span className="text-rose-600">{fatal}</span>
            ) : allOk ? (
              <span className="text-emerald-700">{t("اتحولت ✓", "Forwarded ✓")}</span>
            ) : done ? (
              t("في محادثات موصلتلهاش — السبب تحت كل واحدة", "Some chats did not get it — the reason is under each")
            ) : (
              t(`${selected.length} من ${MAX_TARGETS}`, `${selected.length} of ${MAX_TARGETS}`)
            )}
          </p>
          {done ? (
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
              {t("قفل", "Close")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void send()}
              disabled={!selected.length || busy}
              className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-sm font-bold text-white transition hover:bg-violet-700 disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Forward className="h-4 w-4" />}
              {t("تحويل", "Forward")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
