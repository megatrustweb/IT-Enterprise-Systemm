"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { BIRDIE_PRODUCTS } from "@/data/birdie-products";

/**
 * Shared pieces of the Technical Support suite (MC-SUP-01): the lifecycle vocabulary,
 * the live case feed every support screen reads, and the small building blocks they
 * share. Colors come from the MegaChat warm theme tokens (--mc-*) or plain Tailwind
 * slate/white classes that globals.css already re-maps for light and dark.
 *
 * Every word on these screens follows MegaChat's Arabic / English switch: components
 * call useSupportT() and write t("عربي", "English").
 */

export type Tfn = (ar: string, en: string) => string;
export function useSupportT() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t: Tfn = (ar, en) => (isAr ? ar : en);
  return { isAr, t };
}

export type CaseStatus = "in_progress" | "no_answer" | "maintenance" | "escalated" | "solved";
export const STATUS_ORDER: CaseStatus[] = ["in_progress", "no_answer", "maintenance", "escalated", "solved"];
export const STATUS: Record<CaseStatus, { ar: string; en: string; dot: string; hintAr: string; hintEn: string }> = {
  in_progress: { ar: "قيد الحل", en: "In Progress", dot: "#D99A3D", hintAr: "الموظف شغال على المشكلة", hintEn: "The agent is working on it" },
  no_answer: { ar: "لم يرد", en: "No Answer", dot: "#8C7C82", hintAr: "اتبعتله ومردش — بتتحول لوحدها الساعة 5", hintEn: "We wrote and got no reply — moves here by itself at 5 PM" },
  maintenance: { ar: "صيانة", en: "Maintenance", dot: "#6E8CA0", hintAr: "الجهاز محتاج صيانة — برقم تيكت أودو", hintEn: "The device needs repair — with an Odoo ticket" },
  escalated: { ar: "تصعيد للمدير", en: "Escalated", dot: "#CC7A5C", hintAr: "مستني قرار المدير", hintEn: "Waiting for the manager's decision" },
  solved: { ar: "تم الحل", en: "Solved", dot: "#93AC79", hintAr: "اتقفلت", hintEn: "Closed" },
};
export const statusLabel = (s: string | null | undefined, isAr: boolean) => {
  const x = s ? (STATUS as Record<string, { ar: string; en: string }>)[s] : undefined;
  return x ? (isAr ? x.ar : x.en) : s || "";
};

export type SupportCase = {
  id: number;
  customer_phone: string;
  customer_name: string | null;
  status: CaseStatus;
  owner_username: string | null;
  owner_name: string | null;
  source: "direct" | "call_center" | "renewal" | "manual";
  sent_by_username: string | null;
  sent_by_name: string | null;
  odoo_ticket: string | null;
  escalated_by: string | null;
  escalated_by_name: string | null;
  escalation_reason: string | null;
  opened_at: string;
  first_response_at: string | null;
  status_changed_at: string;
  closed_at: string | null;
};
export type TeamMember = { username: string; name: string; role: string; status: string; on_break: boolean; break_since: string | null; last_seen_at: string | null; online: boolean };
export type CaseMove = { kind: string; reason: string | null; from: string | null; to: string | null; by: string | null; at: string };
export type RenewalInfo = { device: string | null; product: string | null; plan: string | null; status: string; due: string | null };
export type CasesFeed = {
  me: { username: string; manager: boolean };
  settings: { distribution_mode: "round_robin" | "least_load"; no_answer_hour: number };
  counts: Record<string, number>;
  mine: Record<string, number>;
  unassigned: number;
  cases: SupportCase[];
  team: TeamMember[];
  moves: Record<number, CaseMove>;
  renewals: Record<string, RenewalInfo>;
};

/** The live support feed: polled every 8 s, and right after any action (refresh()). */
export function useSupportCases() {
  const [feed, setFeed] = useState<CasesFeed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await fetch("/api/support/cases", { cache: "no-store" });
      const j = await r.json();
      if (j.ok) {
        setFeed(j);
        setError(null);
      } else setError(j.error || "error");
    } catch {
      setError("error");
    } finally {
      busy.current = false;
    }
  }, []);
  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 8000);
    return () => clearInterval(id);
  }, [refresh]);
  const byPhone = new Map<string, SupportCase>();
  for (const c of feed?.cases || []) byPhone.set(c.customer_phone, c);
  return { feed, byPhone, error, refresh };
}

/** "I'm here" every minute, so the distribution knows who is online. */
export function usePresence() {
  useEffect(() => {
    const beat = () => void fetch("/api/support/presence", { method: "POST" }).catch(() => null);
    beat();
    const id = setInterval(beat, 60_000);
    const onVis = () => document.visibilityState === "visible" && beat();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
}

export type ApiResult<T = Record<string, unknown>> = T & { ok: boolean; error?: string; error_en?: string };
export async function supportPost<T = Record<string, unknown>>(url: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await r.json()) as ApiResult<T>;
  } catch {
    return { ok: false, error: "تعذّر الاتصال — جرّب تاني.", error_en: "Could not reach the server — try again." } as ApiResult<T>;
  }
}
/** A refused action's message in the screen's language. */
export function errText(r: { error?: string; error_en?: string } | null | undefined, isAr: boolean, fallbackAr = "حصلت مشكلة", fallbackEn = "Something went wrong") {
  if (!r) return isAr ? fallbackAr : fallbackEn;
  return isAr ? r.error || fallbackAr : r.error_en || r.error || fallbackEn;
}

export function minutesLabel(m: number | null | undefined, isAr = true): string {
  if (m == null) return "—";
  const u = isAr ? { m: "د", h: "س", d: "يوم" } : { m: "m", h: "h", d: "d" };
  if (m < 60) return `${m} ${u.m}`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} ${u.h} ${m % 60 ? `${m % 60} ${u.m}` : ""}`.trim();
  const d = Math.floor(h / 24);
  return `${d} ${u.d} ${h % 24 ? `${h % 24} ${u.h}` : ""}`.trim();
}
export function timeAgo(iso: string | null | undefined, isAr = true): string {
  if (!iso) return "—";
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (m < 1) return isAr ? "دلوقتي" : "just now";
  return isAr ? `من ${minutesLabel(m, true)}` : `${minutesLabel(m, false)} ago`;
}
export function cairoTime(iso: string | null | undefined, isAr = true): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(isAr ? "ar-EG" : "en-GB", { timeZone: "Africa/Cairo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * Reasons the SYSTEM wrote into the history (stored in Arabic) shown in English when
 * the screen is English. What agents typed themselves stays as they wrote it.
 */
const FIXED_REASONS: Record<string, string> = {
  "تحويل من الكول سنتر للدعم الفني": "Handed from the call center to support",
  "الموظف دخل بريك": "The agent went on break",
  "كانت مستنية موظف متاح": "Was waiting for a free agent",
  "رجّعها المدير لنفس الموظف": "The manager handed it back to the same agent",
  "قفلها المدير": "Closed by the manager",
  "آخر رسالة من الموظف والعميل ما ردش": "Our message was last and the customer never replied",
  "تم الحل — رجع للكول سنتر لنفس الموظف اللي بعته": "Solved — back to the call-center agent who sent it",
  "محوّل من الكول سنتر": "Handed over from the call center",
  "محتاج دعم فني بعد الدفع/التجديد": "Needs technical support after the payment / renewal",
  "مفيش رد من العميل لحد الساعة 5": "No reply from the customer by 5 PM",
  "الجهاز محتاج صيانة": "The device needs repair",
  "التوزيع الآلي": "Auto-distribution",
  "رجع لنفس الموظف": "Back to the same agent",
};
export function trSystemText(text: string | null | undefined, isAr: boolean): string {
  const s = String(text || "");
  if (isAr || !s) return s;
  if (FIXED_REASONS[s]) return FIXED_REASONS[s];
  let m = s.match(/^محوّل من الكول سنتر — (.+)$/);
  if (m) return `Handed over from the call center — ${m[1]}`;
  m = s.match(/^المدير فعّل البريك لـ(.+)$/);
  if (m) return `The manager put ${m[1]} on break`;
  m = s.match(/^النظام \(الساعة (\d+)\)$/);
  if (m) return `System (${m[1]}:00 rule)`;
  return s;
}

export function StatusPill({ status, small = false }: { status: CaseStatus; small?: boolean }) {
  const { isAr } = useSupportT();
  const s = STATUS[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-extrabold ${small ? "px-1.5 py-0 text-[10px]" : "px-2.5 py-0.5 text-xs"}`}
      style={{ background: `${s.dot}22`, color: s.dot }}
      title={isAr ? s.hintAr : s.hintEn}
    >
      <span className={`${small ? "h-1.5 w-1.5" : "h-2 w-2"} rounded-full`} style={{ background: s.dot }} />
      {isAr ? s.ar : s.en}
    </span>
  );
}

/** "عميل تجديد (device)" / "Renewal customer (device)" — on the chat row, the chat bar and the history. */
export function RenewalTag({ info, small = false }: { info: RenewalInfo | undefined; small?: boolean }) {
  const { isAr, t } = useSupportT();
  if (!info) return null;
  const device = info.device ? productName(info.device, isAr) : null;
  const title = `${t("عميل تجديد", "Renewal customer")}${device ? ` (${device})` : ""}${info.product ? ` — ${info.product}${info.plan ? ` ${info.plan}` : ""}` : ""}${info.due ? ` · ${t("التجديد", "renews")} ${info.due}` : ""}`;
  return (
    <span
      className={`inline-block max-w-full rounded-lg font-extrabold leading-snug ${small ? "px-2 py-0.5 text-[10px]" : "px-2.5 py-0.5 text-[11px]"}`}
      style={{ background: "#6E8CA022", color: "#4F6F84" }}
      title={title}
    >
      🔄 {t("عميل تجديد", "Renewal customer")}
      {device && (
        <>
          {" ("}
          <bdi>{device}</bdi>
          {")"}
        </>
      )}
    </span>
  );
}

/** A Birdie product's name in the screen's language (stored in Arabic, as on the store). */
export function productName(name: string | null | undefined, isAr: boolean): string {
  const s = String(name || "");
  if (isAr || !s) return s;
  return BIRDIE_PRODUCTS.find((p) => p.name === s)?.en || s;
}

/** Subscription product / plan words as typed in the renewals file, in English when asked. */
export function planLabel(text: string | null | undefined, isAr: boolean): string {
  const s = String(text || "");
  if (isAr || !s) return s;
  if (/^شريحة STC/.test(s)) return "STC 5 GB data SIM";
  if (/اشتراك جهاز GPS/.test(s)) return "GPS subscription";
  const m = s.match(/^(\d+)\s*(شهر|شهور)$/);
  if (m) return `${m[1]} months`;
  return ({ "شهري": "Monthly", "سنوي": "Yearly", "سنة": "1 year", "سنتين": "2 years" } as Record<string, string>)[s] || s;
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  const { isAr, t } = useSupportT();
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={onClose} dir={isAr ? "rtl" : "ltr"}>
      <div
        className={`max-h-[90vh] w-full overflow-y-auto rounded-3xl border border-slate-200 bg-white p-5 shadow-xl ${wide ? "max-w-3xl" : "max-w-md"}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-slate-900">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label={t("إغلاق", "Close")}>
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function PrimaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-extrabold transition disabled:opacity-50 ${props.className || ""}`}
      style={{ background: "var(--mc-amber-fill, #D99A3D)", color: "var(--mc-ink, #1E1822)", ...(props.style || {}) }}
    />
  );
}

export function GhostButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 ${props.className || ""}`}
    />
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-extrabold text-slate-500">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] font-semibold text-slate-400">{hint}</span>}
    </label>
  );
}
export const inputCls = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-[var(--mc-amber,#D99A3D)]";
