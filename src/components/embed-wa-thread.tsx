"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Self-contained WhatsApp thread for the Odoo ticket iframe. It authenticates
 * with the signed embed token (phone/exp/t) on every call — no system session —
 * and reuses the system's own media endpoint (token-scoped) so images, voice
 * notes, videos and documents all render. Replies go out on the support number
 * and land back in the system inbox.
 */

type Media = { kind?: string; mimetype?: string; filename?: string };
type Msg = {
  id: string;
  body: string;
  created_at: string;
  direction: string;
  status?: string | null;
  wa_message_id?: string | null;
  raw_payload?: {
    media?: Media;
    media_kind?: string;
    media_data_url?: string;
    pushName?: string;
    jid_kind?: string;
  } | null;
};

type Auth = { phone: string; exp: string; t: string };

function timeLabel(iso: string) {
  try {
    return new Date(iso).toLocaleString("ar-EG", {
      hour: "2-digit",
      minute: "2-digit",
      day: "2-digit",
      month: "2-digit",
    });
  } catch {
    return "";
  }
}

const isPlaceholder = (b: string) => /^\[.+\]$/.test((b || "").trim());

export function EmbedWaThread({ auth }: { auth: Auth }) {
  const qs = `phone=${encodeURIComponent(auth.phone)}&exp=${encodeURIComponent(auth.exp)}&t=${encodeURIComponent(auth.t)}`;
  const [messages, setMessages] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(true);
  const [expired, setExpired] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);

  const load = useCallback(
    async (background = false) => {
      try {
        const res = await fetch(`/api/whatsapp/embed/thread?${qs}`, { cache: "no-store" });
        if (res.status === 401) {
          setExpired(true);
          return;
        }
        const json = await res.json();
        if (json.ok) {
          setMessages(json.messages || []);
          if (!background || atBottomRef.current) {
            requestAnimationFrame(() =>
              scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight }),
            );
          }
        }
      } catch {
        /* keep last good state */
      } finally {
        setLoading(false);
      }
    },
    [qs],
  );

  useEffect(() => {
    load();
    const id = setInterval(() => load(true), 10000);
    return () => clearInterval(id);
  }, [load]);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setErr("");
    try {
      const res = await fetch("/api/whatsapp/embed/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: auth.phone, exp: auth.exp, t: auth.t, message: body }),
      });
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setErr(json.error || "تعذّر الإرسال");
      } else {
        setText("");
        await load(false);
      }
    } catch {
      setErr("خطأ في الاتصال");
    } finally {
      setSending(false);
    }
  }

  function mediaSrc(m: Msg) {
    return m.wa_message_id
      ? `/api/whatsapp/media/${encodeURIComponent(m.wa_message_id)}?${qs}`
      : "";
  }

  function renderMedia(m: Msg) {
    // Voice notes recorded in the system carry inline audio; everything from
    // WhatsApp streams from the token-scoped media endpoint.
    if (m.raw_payload?.media_kind === "audio" && m.raw_payload?.media_data_url) {
      return <audio controls src={m.raw_payload.media_data_url} className="max-w-[240px]" />;
    }
    const media = m.raw_payload?.media;
    if (!media || !m.wa_message_id) return null;
    const src = mediaSrc(m);
    const kind = media.kind || "";
    if (kind === "image")
      // eslint-disable-next-line @next/next/no-img-element
      return <img src={src} alt="" className="max-h-72 max-w-full rounded-lg" />;
    if (kind === "video") return <video controls src={src} className="max-h-72 max-w-full rounded-lg" />;
    if (kind === "audio") return <audio controls src={src} className="max-w-[240px]" />;
    return (
      <a href={`${src}&download=1`} target="_blank" rel="noreferrer" className="text-sm font-bold text-emerald-700 underline">
        📎 {media.filename || "ملف"}
      </a>
    );
  }

  if (expired) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm font-bold text-slate-500">
        انتهت صلاحية الرابط — أعد فتح التذكرة لتحديث المحادثة.
      </div>
    );
  }

  return (
    <div dir="rtl" className="flex h-full flex-col bg-slate-50" style={{ fontFamily: "system-ui, sans-serif" }}>
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="flex-1 space-y-2 overflow-y-auto p-3"
      >
        {loading && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-slate-400">جارٍ التحميل…</div>
        ) : messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-slate-400">لا توجد رسائل بعد</div>
        ) : (
          messages.map((m) => {
            const out = String(m.direction || "").toLowerCase() !== "inbound";
            const media = renderMedia(m);
            const showBody = m.body && !(media && isPlaceholder(m.body));
            return (
              <div key={m.id} className={`flex ${out ? "justify-start" : "justify-end"}`}>
                <div
                  className={`max-w-[78%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                    out ? "bg-emerald-600 text-white" : "border border-slate-200 bg-white text-slate-800"
                  }`}
                >
                  {m.raw_payload?.jid_kind === "group" && m.raw_payload?.pushName && !out && (
                    <div className="mb-0.5 text-[11px] font-black text-emerald-600">{m.raw_payload.pushName}</div>
                  )}
                  {media && <div className="mb-1">{media}</div>}
                  {showBody && <div className="whitespace-pre-wrap break-words leading-6">{m.body}</div>}
                  <div className={`mt-1 text-[10px] ${out ? "text-emerald-100" : "text-slate-400"}`}>
                    {timeLabel(m.created_at)}
                    {out && m.status === "read" ? " ✓✓" : out && m.status === "delivered" ? " ✓✓" : out ? " ✓" : ""}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t border-slate-200 bg-white p-2">
        {err && <div className="mb-1 px-1 text-xs font-bold text-rose-600">{err}</div>}
        <div className="flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            rows={1}
            placeholder="اكتب ردًا للعميل…"
            className="max-h-28 flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <button
            onClick={send}
            disabled={sending || !text.trim()}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white disabled:opacity-50"
          >
            {sending ? "…" : "إرسال"}
          </button>
        </div>
      </div>
    </div>
  );
}
