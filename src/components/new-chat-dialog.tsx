"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, Send, X } from "lucide-react";

/**
 * "Start a conversation with a number that is not in my chats" — the desktop MegaChat
 * inbox, the same flow as the phone app (1.8.0). Everything is decided by the server
 * (GET/POST /api/whatsapp/new-chat, lib/new-chat-server.ts):
 *   - who has this customer anywhere in the system: a colleague's customer is refused
 *     with her name (support only gets a note: it answers everyone's customers);
 *   - which lines this agent may use: the official (Meta) number opens with an approved
 *     template, a linked number sends a normal first message;
 *   - a reply-only or disconnected line is shown but not offered.
 *
 * Portalled into <body>, so no page header can sit over it (the agent desk's header did),
 * wrapped in the page's own theme (classic, or the warm redesign in light or dark).
 */

type Line = {
  key: string;
  kind: "official" | "linked";
  brand: string;
  label: string;
  number: string | null;
  needs_template: boolean;
  available: boolean;
  reason?: string;
};
type Holder =
  | { state: "free" }
  | { state: "mine"; instance: string | null }
  | { state: "other"; owner_name: string; blocking?: boolean };
type Tpl = { name: string; language: string; varCount: number; bodyText: string };

const LINE_BRAND: Record<string, string> = { iboria: "iboria", mismon: "mismon" };
const BRAND_TINT: Record<string, string> = {
  birdie: "bg-sky-50 text-sky-800 ring-sky-200",
  iboria: "bg-teal-50 text-teal-800 ring-teal-200",
  mismon: "bg-rose-50 text-rose-800 ring-rose-200",
  melsya: "bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-200",
  birdie_support: "bg-sky-50 text-sky-800 ring-sky-200",
};
const BRAND_NAME: Record<string, [string, string]> = {
  birdie: ["بيردي", "Birdie"],
  melsya: ["مليسة", "Melsya"],
  iboria: ["إيبوريا", "Iboria"],
  mismon: ["مس مون", "Mismon"],
  birdie_support: ["الدعم", "Support"],
};

function cleanPhone(input: string): string {
  let d = String(input || "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (/^05\d{8}$/.test(d)) d = `966${d.slice(1)}`;
  else if (/^5\d{8}$/.test(d)) d = `966${d}`;
  else if (/^01[0125]\d{8}$/.test(d)) d = `2${d}`;
  else if (/^1[0125]\d{8}$/.test(d)) d = `20${d}`;
  return /^[1-9]\d{9,14}$/.test(d) ? d : "";
}

export function NewChatDialog({
  initialPhone,
  isAr,
  onClose,
  onStarted,
}: {
  initialPhone: string;
  isAr: boolean;
  onClose: () => void;
  onStarted: (conversation: { phone: string; instance: string | null; customer_name: string | null }) => void;
}) {
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [phone, setPhone] = useState(initialPhone);
  const [name, setName] = useState("");
  const [lines, setLines] = useState<Line[] | null>(null);
  const [holder, setHolder] = useState<Holder | null>(null);
  const [checking, setChecking] = useState(false);
  const [lineKey, setLineKey] = useState("");
  const [templates, setTemplates] = useState<Tpl[] | null>(null);
  const [tplName, setTplName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  // The page theme, read from where the dialog was opened, carried into the portal.
  const anchor = useRef<HTMLSpanElement>(null);
  const [host, setHost] = useState<{ mc: boolean; theme: string | null } | null>(null);
  useEffect(() => {
    const el = anchor.current?.closest<HTMLElement>(".mc-redesign") ?? null;
    setHost({ mc: Boolean(el), theme: el?.getAttribute("data-mc-theme") ?? null });
  }, []);

  const digits = cleanPhone(phone);
  const line = lines?.find((l) => l.key === lineKey) || null;
  const tpl = templates?.find((x) => x.name === tplName) || null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Who has this number + my lines, once typing pauses.
  useEffect(() => {
    const my = ++seq.current;
    const timer = window.setTimeout(async () => {
      setChecking(Boolean(digits));
      try {
        const r = await fetch(`/api/whatsapp/new-chat${digits ? `?phone=${digits}` : ""}`, { cache: "no-store" });
        const j = await r.json();
        if (my !== seq.current) return;
        if (!j.ok) {
          setError(j.error || t("تعذّر الاتصال بالسيستم", "Could not reach the system"));
          setLines((prev) => prev || []);
          return;
        }
        setError("");
        const list: Line[] = j.lines || [];
        setLines(list);
        setHolder(digits ? j.holder || null : null);
        const usable = list.filter((l) => l.available);
        if (usable.length === 1) setLineKey((k) => k || usable[0].key);
      } catch {
        if (my === seq.current) setError(t("تعذّر الاتصال بالسيستم", "Could not reach the system"));
      } finally {
        if (my === seq.current) setChecking(false);
      }
    }, digits ? 400 : 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits]);

  // The chosen official line's approved templates.
  useEffect(() => {
    setTemplates(null);
    setTplName("");
    if (!line || line.kind !== "official") return;
    let alive = true;
    fetch(`/api/whatsapp/new-chat/templates?line=${line.key}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const list: Tpl[] = j.ok ? j.templates || [] : [];
        setTemplates(list);
        if (list.length === 1) setTplName(list[0].name);
      })
      .catch(() => alive && setTemplates([]));
    return () => {
      alive = false;
    };
  }, [line?.key, line?.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  const greet = name.trim() || t("عميلنا العزيز", "there");
  const preview = useMemo(() => (tpl ? (tpl.bodyText || `📋 ${tpl.name}`).replace(/\{\{\s*\d+\s*\}\}/g, greet) : ""), [tpl, greet]);
  const blocked = holder?.state === "other" && holder.blocking !== false;
  const mine = holder?.state === "mine";
  const canSend =
    !busy &&
    Boolean(digits) &&
    !checking &&
    Boolean(holder) &&
    !blocked &&
    !mine &&
    Boolean(line?.available) &&
    (line?.kind === "official" ? Boolean(tpl) : Boolean(text.trim()));

  async function send() {
    if (!canSend || !line) return;
    setBusy(true);
    setError("");
    try {
      const body =
        line.kind === "official"
          ? { phone: digits, line: line.key, customerName: name.trim(), template: { name: tpl!.name, language: tpl!.language, variables: Array.from({ length: tpl!.varCount }, () => greet) } }
          : { phone: digits, line: line.key, customerName: name.trim(), text: text.trim() };
      const r = await fetch("/api/whatsapp/new-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) {
        if (j.holder) setHolder(j.holder);
        setError(j.error || t("الرسالة مطلعتش — جرّب تاني", "The message did not go out — try again"));
        return;
      }
      onStarted({
        phone: j.conversation?.phone || digits,
        instance: j.conversation?.instance || line.key,
        customer_name: j.conversation?.customer_name || null,
      });
    } catch {
      setError(t("تعذّر الإرسال — تأكد من الاتصال", "Send failed — check the connection"));
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-emerald-300 focus:bg-white";

  const dialog = (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        dir={isAr ? "rtl" : "ltr"}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-black text-slate-800">
              <MessageCircle className="h-5 w-5 text-emerald-600" />
              {t("محادثة جديدة", "New conversation")}
            </h3>
            <p className="mt-0.5 text-xs font-semibold text-slate-500">
              {t("لرقم مش في محادثاتك — اختار الخط وابعت", "For a number not in your chats — pick the line and send")}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100" aria-label={t("إغلاق", "Close")}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          <div>
            <label className="mb-1 block text-xs font-extrabold text-slate-500">{t("رقم العميل", "Customer number")}</label>
            <input
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setError("");
              }}
              inputMode="tel"
              dir="ltr"
              autoFocus={!initialPhone}
              placeholder={t("05xxxxxxxx أو 9665…", "05xxxxxxxx or 9665…")}
              className={input}
            />
            {phone.trim() && !digits && (
              <p className="mt-1 text-xs font-semibold text-amber-600">{t("اكتب الرقم كامل بكود الدولة (مثلاً 9665… أو 2010…)", "Type the full number with the country code")}</p>
            )}
          </div>

          {digits && checking && (
            <p className="flex items-center gap-2 text-xs font-semibold text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t("بنشوف الرقم ده في السيستم…", "Looking this number up…")}
            </p>
          )}
          {digits && !checking && holder?.state === "other" && (
            <div className={`rounded-xl p-3 ring-1 ${blocked ? "bg-rose-50 ring-rose-200" : "bg-amber-50 ring-amber-200"}`}>
              <p className={`flex items-center gap-2 text-sm font-black ${blocked ? "text-rose-700" : "text-amber-800"}`}>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {t(`العميل ده مع ${holder.owner_name}`, `This customer is with ${holder.owner_name}`)}
              </p>
              <p className="mt-1 text-xs font-semibold leading-5 text-slate-600">
                {blocked
                  ? t("مينفعش تبدأ معاه محادثة، عشان المحادثة هتروح عندها. لو محتاجه، كلّم مديرك ينقله لك.", "You cannot start a chat: it would land in her inbox. Ask your manager to move the customer to you.")
                  : t("هتكلمه من خط الدعم، والعميل هيفضل مسجل عندها في المبيعات.", "You will write from the support line; the customer stays with her in sales.")}
              </p>
            </div>
          )}
          {digits && !checking && mine && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 p-3 ring-1 ring-emerald-200">
              <p className="flex items-center gap-2 text-sm font-black text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                {t("العميل ده عندك بالفعل", "This customer is already yours")}
              </p>
              <button
                type="button"
                onClick={() => onStarted({ phone: digits, instance: holder.state === "mine" ? holder.instance : null, customer_name: null })}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-700"
              >
                {t("افتح المحادثة", "Open the chat")}
              </button>
            </div>
          )}
          {digits && !checking && holder?.state === "free" && (
            <p className="flex items-center gap-2 text-xs font-black text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t("رقم جديد", "New number")} — {`\u2066+${digits}\u2069`}
            </p>
          )}

          {!blocked && !mine && (
            <>
              <div>
                <label className="mb-1 block text-xs font-extrabold text-slate-500">{t("اسم العميل (اختياري)", "Customer name (optional)")}</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("الاسم", "Name")} className={input} />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-extrabold text-slate-500">{t("تبعت من أنهي خط؟", "Send from which line?")}</label>
                {lines === null ? (
                  <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                ) : lines.length === 0 ? (
                  <p className="text-xs font-semibold text-amber-600">{t("مفيش خطوط مفتوحة لك — كلّم مديرك.", "No lines are open to you — ask your manager.")}</p>
                ) : (
                  <div className="space-y-2">
                    {lines.map((l) => {
                      const on = l.key === lineKey;
                      const brandKey = LINE_BRAND[l.key] || l.brand;
                      const bn = BRAND_NAME[brandKey];
                      return (
                        <button
                          key={l.key}
                          type="button"
                          disabled={!l.available}
                          onClick={() => setLineKey(l.key)}
                          className={`flex w-full items-start gap-3 rounded-xl border p-3 text-start transition disabled:cursor-not-allowed disabled:opacity-50 ${
                            on ? "border-emerald-500 bg-emerald-50 ring-2 ring-emerald-200" : "border-slate-200 bg-white hover:border-emerald-300"
                          }`}
                        >
                          <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${on ? "border-emerald-600" : "border-slate-300"}`}>
                            {on && <span className="h-2 w-2 rounded-full bg-emerald-600" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              {bn && <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ring-1 ${BRAND_TINT[brandKey] || "bg-slate-100 text-slate-700 ring-slate-200"}`}>{isAr ? bn[0] : bn[1]}</span>}
                              <span className="text-sm font-black text-slate-800">{l.label}</span>
                              {l.number && <span className="text-xs font-semibold text-slate-400">{`\u2066${l.number}\u2069`}</span>}
                            </span>
                            <span className={`mt-1 block text-xs font-bold ${l.kind === "official" ? "text-sky-700" : "text-amber-700"}`}>
                              {l.kind === "official" ? t("رسمي من ميتا — لازم قالب معتمد", "Official (Meta) — needs an approved template") : t("رقم مربوط — رسالة عادية من غير قالب", "Linked number — a normal message, no template")}
                            </span>
                            {!l.available && l.reason && <span className="mt-0.5 block text-xs font-bold text-rose-600">{l.reason}</span>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {line?.kind === "official" && (
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold text-slate-500">{t("القالب", "Template")}</label>
                  {templates === null ? (
                    <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                  ) : templates.length === 0 ? (
                    <p className="text-xs font-semibold text-amber-600">{t("مفيش قوالب معتمدة للرقم ده لسه.", "No approved templates for this number yet.")}</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {templates.map((x) => (
                        <button
                          key={`${x.name}:${x.language}`}
                          type="button"
                          onClick={() => setTplName(x.name)}
                          className={`rounded-full px-3 py-1.5 text-xs font-black ring-1 ${tplName === x.name ? "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-slate-700 ring-slate-200 hover:ring-emerald-300"}`}
                        >
                          {x.name}
                        </button>
                      ))}
                    </div>
                  )}
                  {tpl && (
                    <div className="mt-2 rounded-xl bg-sky-50 p-3 ring-1 ring-sky-100">
                      <p className="text-[11px] font-extrabold text-slate-500">{t("هتوصل للعميل كده:", "The customer will receive:")}</p>
                      <p className="mt-1 whitespace-pre-wrap text-sm font-semibold leading-6 text-slate-800">{preview}</p>
                    </div>
                  )}
                </div>
              )}
              {line?.kind === "linked" && (
                <div>
                  <label className="mb-1 block text-xs font-extrabold text-slate-500">{t("الرسالة الأولى", "First message")}</label>
                  <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder={t("اكتب رسالتك للعميل…", "Write your message…")} className={`${input} resize-none`} />
                </div>
              )}
            </>
          )}

          {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
        </div>

        {!blocked && !mine && (
          <div className="flex gap-2 border-t border-slate-200 px-5 py-3">
            <button
              type="button"
              onClick={() => void send()}
              disabled={!canSend}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-black text-white hover:bg-emerald-700 disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {line?.kind === "official" ? t("إرسال القالب", "Send template") : t("إرسال", "Send")}
            </button>
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
              {t("إلغاء", "Cancel")}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (!host || typeof document === "undefined") return <span ref={anchor} hidden />;
  return createPortal(
    <div className={host.mc ? "mc-redesign" : undefined} data-mc-theme={host.theme ?? undefined} style={{ display: "contents" }}>
      {dialog}
    </div>,
    document.body,
  );
}
