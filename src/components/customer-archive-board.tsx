"use client";

/*
 * Customer archive (Asmaa Ahmed — operations & specialists manager), components/customer-archive-board.tsx.
 *
 * Every customer from a line's WhatsApp backup, who already sits with an agent (name shown) and
 * who doesn't, and a distribution wizard that hands N unassigned customers to the brand's
 * specialists: several at once, split evenly / by load / by hand, now or as a daily drip, with
 * a review step and an undo-able history. It talks only to /api/call-center/archive/**
 * (lib/customer-archive-server.ts + the wa_archive_* database functions).
 *
 * Distributing is real: the chat is copied to the specialist's inbox on the line and the
 * customer is registered to her. A big "now" batch is handed over in rounds (/deliver),
 * with progress shown; daily batches arrive at 09:00 Riyadh (server cron).
 *
 * Theming follows whatsapp-lines-board.tsx: neutral (white/slate) and violet classes for chrome,
 * which `.mc-redesign` remaps to the warm palette in both themes; semantic colours only as tints,
 * dots and icons. Dialogs are portalled into <body> carrying the page's theme and direction.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  BellOff,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  Clock,
  Globe,
  Info,
  ListChecks,
  LoaderCircle,
  MessageCircle,
  RotateCcw,
  Scale,
  Search,
  Send,
  SlidersHorizontal,
  Smartphone,
  Split,
  Undo2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Translate = (ar: string, en: string) => string;
const BASE = "/api/call-center/archive";

/* ----------------------------------- types ------------------------------------- */

type YearRow = { year: string; total: number; free: number; owned: number; given: number };
type CountryRow = { cc: string; label: string; total: number; free: number };
type Summary = {
  total: number;
  free: number;
  owned: number;
  given: number;
  scheduled: number;
  nowrite?: number;
  given_today: number;
  in_system: number;
  years: YearRow[];
  countries: CountryRow[];
  line: { key: string; tail: string; replies_only: boolean; free_reply?: boolean };
  error?: string;
};
type Agent = { username: string; name: string; status: string; current: number; given: number; scheduled: number; given_today: number; total: number };
type PoolRow = {
  phone: string;
  cc: string;
  msgs: number;
  inbound: number;
  first_ts: number;
  last_ts: number;
  last_txt: string | null;
  last_type: number | null;
  last_from_me: number | null;
  owner_name: string;
  owner_brand: string;
  in_system: number;
  given_to: string | null;
  given_state: "given" | "scheduled" | null;
  given_day: number | null;
  /** free | owned | given | scheduled | nowrite (never wrote to us: kept out of distribution) */
  state?: string;
};
type Filters = { status: string; year: string; from: string; to: string; cc: string; wrote: boolean; waiting: boolean; min_msgs: number; q: string; sort: string };
type PlanAgent = { username: string; name: string; n: number; before: number; after: number; first_day: number; days: number };
type Plan = { total: number; agents: PlanAgent[]; days: number; range: { min: number; max: number }; with_inbound: number; sample: { phone: string; last_ts: number; msgs: number; agent: string; day: number }[]; error?: string };
type Batch = { id: number; label: string; at: number; n: number; mode: string; per_day: number; split: string; agents: { username: string; name: string; n: number }[]; given: number; scheduled: number; kept?: number; left?: number; undone?: boolean; by: string };
type DistributeResult = { ok?: boolean; batch?: number; n?: number; error?: string; agents?: PlanAgent[]; delivered?: number; kept?: number; returned?: number; remaining?: number; scheduled?: number };
type ChatMsg = { id: number; from_me: number; ts: number; t: number; txt: string | null; dur: number | null; cap: string | null; has_thumb: number | null };

const EMPTY_FILTERS: Filters = { status: "all", year: "", from: "", to: "", cc: "", wrote: false, waiting: false, min_msgs: 0, q: "", sort: "new" };

/**
 * viewOnly (2026-12-01): a staff member's phone backup, shown for reading only — no
 * distribution wizard, no selection, no history (the server refuses those too). who* is
 * the name on the "last message" side of the chat; since* is where its customers start.
 */
type BrandTab = {
  key: string;
  ar: string;
  en: string;
  ready: boolean;
  line: string;
  viewOnly?: boolean;
  whoAr?: string;
  whoEn?: string;
  sinceAr?: string;
  sinceEn?: string;
};
const BRANDS: BrandTab[] = [
  { key: "melsya", ar: "ميلسا", en: "Melsya", ready: true, line: "melsya_2" },
  { key: "sayed", ar: "باك أب بيردي سيد", en: "Birdie backup · Sayed", ready: true, line: "bk_sayed_birdie", viewOnly: true, whoAr: "سيد", whoEn: "Sayed", sinceAr: "مارس 2024", sinceEn: "Mar 2024" },
  { key: "engy", ar: "باك أب ميلسا إنجي", en: "Melsya backup · Engy", ready: true, line: "bk_engy_melsya", viewOnly: true, whoAr: "إنجي", whoEn: "Engy", sinceAr: "سبتمبر 2024", sinceEn: "Sep 2024" },
  { key: "mismon", ar: "مس مون", en: "Mismon", ready: false, line: "mismon" },
  { key: "iboria", ar: "إيبوريا", en: "Iboria", ready: false, line: "iboria" },
];

/* ---------------------------------- helpers ------------------------------------ */

/** Never throws: a network failure or a non-JSON answer comes back as { error }. */
async function get<T>(path: string): Promise<T> {
  try {
    const r = await fetch(`${BASE}${path}`, { cache: "no-store" });
    return (await r.json()) as T;
  } catch {
    return { error: "network" } as T;
  }
}
async function post<T>(path: string, body: unknown): Promise<T> {
  try {
    const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await r.json()) as T;
  } catch {
    return { error: "network" } as T;
  }
}
const errText = (e: string | undefined, t: Translate) => (!e || e === "network" ? t("الاتصال بالسيستم وقع — جرّبي تاني", "Connection problem — try again") : e);

const fmt = (n: number | null | undefined) => Number(n || 0).toLocaleString("en-US");
const CC = ["966", "971", "965", "967", "968", "974", "973", "962", "964", "963", "961", "970", "212", "213", "216", "218", "249", "20", "44", "1"];
function fmtPhone(p: string): string {
  const cc = CC.find((c) => p.startsWith(c)) || p.slice(0, 3);
  const r = p.slice(cc.length);
  return `+${cc} ${r.length > 6 ? `${r.slice(0, r.length - 7)} ${r.slice(-7, -4)} ${r.slice(-4)}` : r}`.trim();
}
function dateOf(ms: number, isAr: boolean, withYear = true): string {
  return new Date(ms).toLocaleDateString(isAr ? "ar-EG-u-nu-latn" : "en-GB", { day: "numeric", month: "long", ...(withYear ? { year: "numeric" } : {}) });
}
function monthOf(ms: number, isAr: boolean): string {
  return new Date(ms).toLocaleDateString(isAr ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric" });
}
function timeOf(ms: number, isAr: boolean): string {
  return new Date(ms).toLocaleTimeString(isAr ? "ar-EG-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit" });
}
function since(ms: number, t: Translate): string {
  const days = Math.floor((Date.now() - ms) / 86_400_000);
  if (days < 1) return t("النهارده", "today");
  if (days < 30) return t(`من ${days} يوم`, `${days} d ago`);
  const months = Math.floor(days / 30.4);
  if (months < 12) return t(`من ${months} شهر`, `${months} mo ago`);
  const years = Math.floor(months / 12);
  return t(`من ${years} سنة${months % 12 ? ` و${months % 12} شهر` : ""}`, `${years} y ago`);
}
function ago(sec: number, t: Translate, isAr: boolean): string {
  const s = Math.max(1, Math.round(Date.now() / 1000 - sec));
  if (s < 60) return t("من ثواني", "seconds ago");
  if (s < 3600) return t(`من ${Math.round(s / 60)} دقيقة`, `${Math.round(s / 60)} min ago`);
  if (s < 86400) return t(`من ${Math.round(s / 3600)} ساعة`, `${Math.round(s / 3600)} h ago`);
  return dateOf(sec * 1000, isAr);
}
const TYPES: Record<number, [string, string]> = {
  1: ["📷 صورة", "📷 Photo"],
  2: ["🎤 رسالة صوتية", "🎤 Voice note"],
  3: ["🎬 فيديو", "🎬 Video"],
  4: ["👤 جهة اتصال", "👤 Contact"],
  5: ["📍 موقع", "📍 Location"],
  9: ["📄 ملف", "📄 Document"],
  13: ["GIF", "GIF"],
  15: ["🚫 رسالة اتمسحت", "🚫 Deleted message"],
  16: ["📍 موقع مباشر", "📍 Live location"],
  20: ["ملصق", "Sticker"],
  42: ["📷 صورة (مرة واحدة)", "📷 View-once photo"],
  43: ["🎬 فيديو (مرة واحدة)", "🎬 View-once video"],
  90: ["📞 مكالمة واتساب", "📞 WhatsApp call"],
};
function lastLine(r: PoolRow, isAr: boolean): string {
  const k = r.last_type;
  if (k && TYPES[k]) return TYPES[k][isAr ? 0 : 1] + (r.last_txt ? ` · ${r.last_txt}` : "");
  if (k === 7) return isAr ? "📣 جه من إعلان" : "📣 Came from an ad";
  return r.last_txt || (isAr ? "رسالة" : "Message");
}
const isFree = (r: PoolRow) => (r.state ? r.state === "free" : !r.owner_name && !r.given_to);

/* ------------------------------ theme + portal --------------------------------- */

function useHostTheme(ref: RefObject<HTMLElement>): string | null {
  const [theme, setTheme] = useState<string | null>(null);
  useEffect(() => {
    const host = ref.current?.closest<HTMLElement>(".mc-redesign[data-mc-theme]") ?? null;
    const read = () => setTheme(host?.getAttribute("data-mc-theme") || null);
    read();
    if (!host) return;
    const watch = new MutationObserver(read);
    watch.observe(host, { attributes: true, attributeFilter: ["data-mc-theme"] });
    return () => watch.disconnect();
  }, [ref]);
  return theme;
}

function Dialog({ theme, dir, title, subtitle, onClose, children, footer, size = "md" }: { theme: string | null; dir: string; title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: "md" | "lg" | "xl" }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (typeof document === "undefined") return null;
  const width = size === "xl" ? "sm:max-w-4xl" : size === "lg" ? "sm:max-w-2xl" : "sm:max-w-md";
  return createPortal(
    <div className={theme ? "mc-redesign" : undefined} data-mc-theme={theme ?? undefined} dir={dir} style={{ display: "contents" }}>
      <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div role="dialog" aria-modal="true" className={`flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white text-slate-800 shadow-2xl sm:rounded-3xl ${width}`}>
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
              {subtitle && <div className="mt-0.5 text-xs font-semibold text-slate-500">{subtitle}</div>}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-500 ring-violet-300 focus:outline-none focus:ring-2" aria-label="close">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          {footer && <div className="border-t border-slate-200 px-5 py-3">{footer}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------------------------- small UI ----------------------------------- */

function Segmented<T extends string>({ value, options, onChange, size = "md" }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`inline-flex items-center gap-1.5 rounded-lg font-bold transition ${size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm"} ${value === o.value ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function StatusChip({ r, t, viewOnly = false }: { r: PoolRow; t: Translate; viewOnly?: boolean }) {
  if (r.given_to) {
    const sched = r.given_state === "scheduled";
    return (
      <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${sched ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-violet-50 text-violet-700 ring-violet-200"}`} title={r.given_to}>
        {sched ? <Clock className="h-3.5 w-3.5 shrink-0" /> : <Send className="h-3.5 w-3.5 shrink-0" />}
        <span dir="auto" className="truncate">{r.given_to}</span>
        <span className="shrink-0 text-[10px] opacity-75">{sched ? t(`يوم ${(r.given_day || 0) + 1}`, `day ${(r.given_day || 0) + 1}`) : t("من الأرشيف", "from archive")}</span>
      </span>
    );
  }
  if (r.owner_name) {
    const brand = r.owner_brand === "melsya" ? t("ميلسا", "Melsya") : r.owner_brand === "birdie" ? t("بيردي", "Birdie") : "";
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-800 ring-1 ring-sky-200" title={r.owner_name}>
        <UserCheck className="h-3.5 w-3.5 shrink-0" />
        <span dir="auto" className="truncate">{r.owner_name}</span>
        {brand && <span className="shrink-0 text-[10px] opacity-75">{brand}</span>}
      </span>
    );
  }
  if (r.state === "nowrite") {
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-500 ring-1 ring-slate-200"
        title={
          viewOnly
            ? t("صاحب الموبايل بس اللي بعتله (غالبًا برودكاست)", "Only the phone's owner wrote to him (mostly broadcasts)")
            : t("ميلسا بس اللي بعتتله (غالبًا برودكاست) — مش بيتوزع", "Only Melsya wrote to him (mostly broadcasts) — not distributed")
        }
      >
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        {t("مكتبش لنا قبل كده", "Never wrote to us")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200">
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      {viewOnly ? t("مش على أي إيجنت", "On no agent") : t("متاح", "Available")}
      {r.in_system ? <span className="text-[10px] opacity-75">{t("على السيستم", "in system")}</span> : null}
    </span>
  );
}

/* ---------------------------------- page --------------------------------------- */

export function CustomerArchiveBoard() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t: Translate = useCallback((ar, en) => (isAr ? ar : en), [isAr]);
  const dir = isAr ? "rtl" : "ltr";
  const rootRef = useRef<HTMLDivElement>(null);
  const theme = useHostTheme(rootRef);

  const [brand, setBrand] = useState<string>("melsya");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [history, setHistory] = useState<Batch[]>([]);
  const [rows, setRows] = useState<PoolRow[]>([]);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [offset, setOffset] = useState(0);
  const [loadingRows, setLoadingRows] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [wizard, setWizard] = useState<null | { fromSelection: boolean }>(null);
  const [chatPhone, setChatPhone] = useState<string | null>(null);
  const [howOpen, setHowOpen] = useState(true);
  const [toast, setToast] = useState<string>("");
  const [searchText, setSearchText] = useState("");
  const LIMIT = 50;

  useEffect(() => {
    try {
      if (localStorage.getItem("archive_how_closed") === "1") setHowOpen(false);
    } catch {
      /* ignore */
    }
  }, []);

  const [loadError, setLoadError] = useState("");
  const brandRef = useRef(brand);
  brandRef.current = brand;
  const loadTop = useCallback(async () => {
    const asked = brand;
    const q = `?brand=${encodeURIComponent(asked)}`;
    const viewOnly = Boolean(BRANDS.find((b) => b.key === asked)?.viewOnly);
    const [s, a, h] = await Promise.all([
      get<Summary>(`/summary${q}`),
      viewOnly ? Promise.resolve([] as Agent[]) : get<Agent[]>(`/agents${q}`),
      viewOnly ? Promise.resolve([] as Batch[]) : get<Batch[]>(`/history${q}`),
    ]);
    if (brandRef.current !== asked) return; // the tab changed while this was loading
    if (s && typeof s.total === "number") {
      setSummary(s);
      setLoadError("");
    } else {
      setLoadError(errText((s as { error?: string })?.error, t));
    }
    setAgents(Array.isArray(a) ? a : []);
    setHistory(Array.isArray(h) ? h : []);
  }, [t, brand]);

  const seq = useRef(0);
  const loadRows = useCallback(async () => {
    const my = ++seq.current;
    setLoadingRows(true);
    const qs = new URLSearchParams({
      brand,
      status: filters.status,
      year: filters.year,
      from: filters.from,
      to: filters.to,
      cc: filters.cc,
      wrote: filters.wrote ? "1" : "",
      waiting: filters.waiting ? "1" : "",
      min_msgs: String(filters.min_msgs || ""),
      q: filters.q,
      sort: filters.sort,
      offset: String(offset),
      limit: String(LIMIT),
    });
    const d = await get<{ total: number; items: PoolRow[] }>(`/pool?${qs}`);
    if (my !== seq.current) return;
    setRows(Array.isArray(d.items) ? d.items : []);
    setTotal(d.total || 0);
    setLoadingRows(false);
  }, [filters, offset, brand]);

  // Another tab: start from a clean page (its own numbers, no filters, nothing selected).
  const firstBrand = useRef(true);
  useEffect(() => {
    if (firstBrand.current) {
      firstBrand.current = false;
      return;
    }
    setSummary(null);
    setRows([]);
    setTotal(0);
    setSelected(new Set());
    setFilters(EMPTY_FILTERS);
    setOffset(0);
    setSearchText("");
    setLoadError("");
    setWizard(null);
  }, [brand]);

  useEffect(() => {
    void loadTop();
  }, [loadTop]);
  useEffect(() => {
    void loadRows();
  }, [loadRows]);
  useEffect(() => {
    const id = window.setTimeout(() => {
      const q = searchText.replace(/\D/g, "");
      setFilters((f) => (f.q === q ? f : { ...f, q }));
      setOffset(0);
    }, 300);
    return () => window.clearTimeout(id);
  }, [searchText]);

  const setF = (patch: Partial<Filters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setOffset(0);
  };
  const say = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 5500);
  };
  const refreshAll = () => {
    void loadTop();
    void loadRows();
  };

  const brandInfo = BRANDS.find((b) => b.key === brand) || BRANDS[0];
  const viewOnly = Boolean(brandInfo.viewOnly);
  const who = viewOnly ? (isAr ? brandInfo.whoAr || brandInfo.ar : brandInfo.whoEn || brandInfo.en) : isAr ? "ميلسا" : "Melsya";
  const activeFilterCount =
    (filters.year ? 1 : 0) + (filters.from || filters.to ? 1 : 0) + (filters.cc ? 1 : 0) + (filters.wrote ? 1 : 0) + (filters.waiting ? 1 : 0) + (filters.min_msgs ? 1 : 0) + (filters.q ? 1 : 0);
  const freeOnPage = rows.filter(isFree);
  // One array per opening of the wizard: a fresh [] on every render would re-run its plan.
  const wizardPhones = useMemo(() => (wizard?.fromSelection ? [...selected] : []), [wizard, selected]);
  const allPageSelected = freeOnPage.length > 0 && freeOnPage.every((r) => selected.has(r.phone));

  return (
    <div ref={rootRef} dir={dir} className="min-h-full space-y-5 p-4 text-slate-800 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-slate-900">
            <Archive className="h-6 w-6 text-violet-600" />
            {t("أرشيف عملاء الواتساب", "WhatsApp customer archive")}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {summary && viewOnly
              ? t(
                  `${fmt(summary.total)} عميل من ${brandInfo.ar} • للعرض بس — مفيش توزيع منه`,
                  `${fmt(summary.total)} customers from ${brandInfo.en} • view only — nothing is distributed from it`,
                )
              : summary && brandInfo.ready
              ? t(
                  `${fmt(summary.total)} عميل من الباك أب • ${fmt(summary.free)} متاح للتوزيع • خط ${isAr ? brandInfo.ar : brandInfo.en} (…${summary.line.tail})`,
                  `${fmt(summary.total)} customers from the backup • ${fmt(summary.free)} available • ${brandInfo.en} line (…${summary.line.tail})`,
                )
              : t("عملاء الخطوط من الباك أب بتاع الموبايل", "Customers from each line's phone backup")}
          </p>
        </div>
        {!viewOnly && <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setHowOpen((v) => !v);
              try {
                localStorage.setItem("archive_how_closed", howOpen ? "1" : "0");
              } catch {
                /* ignore */
              }
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 ring-violet-300 focus:outline-none focus:ring-2"
          >
            <CircleHelp className="h-4 w-4" />
            {t("إزاي بتشتغل؟", "How it works")}
          </button>
          <button
            type="button"
            disabled={!brandInfo.ready || !summary?.free}
            onClick={() => setWizard({ fromSelection: false })}
            className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-extrabold text-white shadow-sm ring-violet-300 focus:outline-none focus:ring-2 disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            {t("وزّعي عملاء", "Distribute customers")}
          </button>
        </div>}
      </div>

      {/* Brand tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={brand}
          onChange={(v) => setBrand(v)}
          options={BRANDS.map((b) => ({
            value: b.key,
            label: (
              <>
                {isAr ? b.ar : b.en}
                {b.ready ? (
                  brand === b.key ? <span className="rounded-full bg-white/30 px-1.5 text-[11px]">{summary ? fmt(summary.total) : "…"}</span> : null
                ) : (
                  <span className={`rounded-full px-1.5 text-[11px] ${brand === b.key ? "bg-white/30" : "bg-white text-slate-400"}`}>{t("قريبًا", "soon")}</span>
                )}
              </>
            ),
          }))}
        />
        {summary && viewOnly && (
          <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-slate-600 ring-1 ring-slate-200">
            <Smartphone className="h-3.5 w-3.5 shrink-0 text-violet-600" />
            <span>{t(`موبايل ${who}${summary.line.tail ? ` (…${summary.line.tail})` : ""}`, `${who}'s phone${summary.line.tail ? ` (…${summary.line.tail})` : ""}`)}</span>
            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
            <span className="text-slate-500">{t("للعرض بس — مفيش توزيع", "View only — no distribution")}</span>
          </div>
        )}
        {summary && brandInfo.ready && !viewOnly && (
          <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-1.5 text-xs font-bold text-slate-600 ring-1 ring-slate-200">
            <Smartphone className="h-3.5 w-3.5 shrink-0 text-violet-600" />
            <span>
              {t(`خط ${isAr ? brandInfo.ar : brandInfo.en} (…${summary.line.tail})`, `${brandInfo.en} line (…${summary.line.tail})`)}
            </span>
            <span className={`h-1.5 w-1.5 rounded-full ${summary.line.free_reply ? "bg-emerald-500" : "bg-amber-500"}`} />
            <span className="text-slate-500">
              {summary.line.free_reply
                ? t("الأخصائية تقدر تكلم العميل في أي وقت", "Specialists can message anytime")
                : t("رد بس — بعد ما العميل يكتب", "Reply-only — after the customer writes")}
            </span>
          </div>
        )}
      </div>

      {loadError && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700 ring-1 ring-rose-200">
          <span className="flex items-center gap-2">
            <Info className="h-4 w-4 shrink-0" />
            {loadError}
          </span>
          <button type="button" onClick={refreshAll} className="rounded-lg bg-white px-3 py-1 text-xs font-extrabold ring-1 ring-rose-200">
            {t("حاولي تاني", "Retry")}
          </button>
        </div>
      )}

      {!brandInfo.ready ? (
        <ComingSoon t={t} name={isAr ? brandInfo.ar : brandInfo.en} line={brandInfo.line} />
      ) : (
        <>
          {howOpen && !viewOnly && <HowItWorks t={t} tail={summary?.line.tail || "08"} freeReply={Boolean(summary?.line.free_reply)} onClose={() => { setHowOpen(false); try { localStorage.setItem("archive_how_closed", "1"); } catch { /* ignore */ } }} />}

          {viewOnly && (
            <div className="flex items-start gap-3 rounded-2xl bg-white px-4 py-3 text-sm font-semibold leading-6 text-slate-600 ring-1 ring-slate-200">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" />
              <span>
                {t(
                  `ده باك أب موبايل ${who}، كل محادثات عملائه من ${brandInfo.sinceAr || ""} لحد 1 ديسمبر 2026. للعرض بس: مفيش توزيع منه، ومحدش بيتبعتله حاجة. لو العميل عليه إيجنت على السيستم، اسمه ظاهر جنبه.`,
                  `${who}'s phone backup: every customer chat from ${brandInfo.sinceEn || ""} to 1 Dec 2026. View only: nothing is distributed from it and nothing is sent. If a customer has an agent in the system, the name is shown.`,
                )}
              </span>
            </div>
          )}

          {/* KPIs */}
          {viewOnly ? (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi
              active={filters.status === "all"}
              onClick={() => setF({ status: "all" })}
              icon={<Archive className="h-4 w-4" />}
              tint="bg-slate-100 text-slate-600"
              label={t("إجمالي الباك أب", "Backup total")}
              value={summary?.total}
              note={t(`كل عملاء ${who} من ${brandInfo.sinceAr || ""}`, `Every customer of ${who} since ${brandInfo.sinceEn || ""}`)}
            />
            <Kpi
              active={filters.status === "free"}
              onClick={() => setF({ status: "free" })}
              icon={<span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />}
              tint="bg-emerald-50"
              label={t("مش على أي إيجنت", "On no agent")}
              value={summary?.free}
              note={
                summary?.nowrite
                  ? t(`وكتبوا قبل كده • ${fmt(summary.nowrite)} تانيين مكتبوش خالص`, `And have written • ${fmt(summary.nowrite)} more never wrote`)
                  : t("وكتبوا قبل كده", "And have written")
              }
            />
            <Kpi
              active={filters.status === "owned"}
              onClick={() => setF({ status: "owned" })}
              icon={<UserCheck className="h-4 w-4" />}
              tint="bg-sky-50 text-sky-700"
              label={t("عليهم إيجنت على السيستم", "With an agent in the system")}
              value={summary?.owned}
              note={
                summary?.given
                  ? t(`اسم الإيجنت ظاهر جنبهم • و${fmt(summary.given)} اتوزعوا قبل كده من أرشيف ميلسا`, `Agent shown • ${fmt(summary.given)} more were distributed from the Melsya archive`)
                  : t("اسم الإيجنت ظاهر جنبهم", "Agent name shown")
              }
            />
            <Kpi
              active={false}
              onClick={() => setF({ status: "all" })}
              icon={<MessageCircle className="h-4 w-4" />}
              tint="bg-violet-50 text-violet-700"
              label={t("ليهم محادثة على السيستم", "Have a chat in the system")}
              value={summary?.in_system}
              valueClass="text-violet-700"
              note={t("على أي خط من خطوط السيستم دلوقتي", "On any system line right now")}
            />
          </div>
          ) : (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Kpi
              active={filters.status === "all"}
              onClick={() => setF({ status: "all" })}
              icon={<Archive className="h-4 w-4" />}
              tint="bg-slate-100 text-slate-600"
              label={t("إجمالي الأرشيف", "Archive total")}
              value={summary?.total}
              note={t("كل عملاء خط ميلسا من مارس 2019 لحد النهارده", "Every Melsya-line customer since Mar 2019")}
            />
            <Kpi
              active={filters.status === "free"}
              onClick={() => setF({ status: "free" })}
              icon={<span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />}
              tint="bg-emerald-50"
              label={t("متاحين للتوزيع", "Available")}
              value={summary?.free}
              note={
                summary?.nowrite
                  ? t(`مش على أي إيجنت وكتبوا لنا قبل كده • ${fmt(summary.nowrite)} مكتبوش لنا خالص ومش بيتوزعوا`, `On no agent and have written to us • ${fmt(summary.nowrite)} never wrote and are not distributed`)
                  : t("مش على أي إيجنت — دول اللي تقدري توزعيهم", "On no agent — these can be distributed")
              }
            />
            <Kpi
              active={filters.status === "owned"}
              onClick={() => setF({ status: "owned" })}
              icon={<UserCheck className="h-4 w-4" />}
              tint="bg-sky-50 text-sky-700"
              label={t("عليهم إيجنت بالفعل", "Already with an agent")}
              value={summary?.owned}
              note={t("موجودين على السيستم — اسم الإيجنت ظاهر جنبهم ومش بيتوزعوا", "In the system — agent shown, never redistributed")}
            />
            <Kpi
              active={filters.status === "given" || filters.status === "scheduled"}
              onClick={() => setF({ status: "given" })}
              icon={<Send className="h-4 w-4" />}
              tint="bg-violet-50 text-violet-700"
              label={t("اتوزعوا من الأرشيف", "Distributed")}
              value={summary?.given}
              valueClass="text-violet-700"
              note={
                summary
                  ? t(
                      `${fmt(summary.given_today)} النهارده${summary.scheduled ? ` • ${fmt(summary.scheduled)} مجدولين للأيام الجاية` : ""}`,
                      `${fmt(summary.given_today)} today${summary.scheduled ? ` • ${fmt(summary.scheduled)} scheduled` : ""}`,
                    )
                  : ""
              }
            />
          </div>
          )}

          {/* Years + agents */}
          <div className={viewOnly ? "grid gap-4" : "grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]"}>
            <YearsCard t={t} viewOnly={viewOnly} years={summary?.years || []} activeYear={filters.year} onPick={(y) => setF({ year: filters.year === y ? "" : y, from: "", to: "" })} />
            {!viewOnly && <AgentsCard t={t} agents={agents} />}
          </div>

          {/* Customers */}
          <section className="rounded-3xl border border-slate-200 bg-white shadow-sm">
            <div className="space-y-3 border-b border-slate-200 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={t("دوّري برقم العميل…", "Search by number…")}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pe-3 ps-9 text-sm font-semibold outline-none ring-violet-300 focus:ring-2"
                  />
                </div>
                <Segmented
                  size="sm"
                  value={filters.status}
                  onChange={(v) => setF({ status: v })}
                  options={
                    viewOnly
                      ? [
                          { value: "all", label: t("الكل", "All") },
                          { value: "free", label: t("مش على إيجنت", "On no agent") },
                          { value: "owned", label: t("عليه إيجنت", "With agent") },
                        ]
                      : [
                          { value: "all", label: t("الكل", "All") },
                          { value: "free", label: t("متاح", "Available") },
                          { value: "owned", label: t("عليه إيجنت", "With agent") },
                          { value: "given", label: t("اتوزع", "Distributed") },
                          { value: "scheduled", label: t("مجدول", "Scheduled") },
                        ]
                  }
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <SlidersHorizontal className="h-4 w-4 text-slate-400" />
                <select value={filters.year} onChange={(e) => setF({ year: e.target.value, from: "", to: "" })} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold outline-none">
                  <option value="">{t("كل السنين", "All years")}</option>
                  {(summary?.years || []).map((y) => (
                    <option key={y.year} value={y.year}>
                      {t(`آخر تواصل ${y.year}`, `Last contact ${y.year}`)}
                    </option>
                  ))}
                </select>
                <select value={filters.cc} onChange={(e) => setF({ cc: e.target.value })} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold outline-none">
                  <option value="">{t("كل البلاد", "All countries")}</option>
                  {(summary?.countries || []).map((c) => (
                    <option key={c.cc} value={c.cc}>
                      {c.label} · {fmt(c.total)}
                    </option>
                  ))}
                </select>
                <select value={String(filters.min_msgs)} onChange={(e) => setF({ min_msgs: Number(e.target.value) })} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold outline-none">
                  <option value="0">{t("أي عدد رسايل", "Any message count")}</option>
                  <option value="3">{t("3 رسايل وأكتر", "3+ messages")}</option>
                  <option value="5">{t("5 رسايل وأكتر", "5+ messages")}</option>
                  <option value="10">{t("10 رسايل وأكتر", "10+ messages")}</option>
                  <option value="25">{t("25 رسالة وأكتر", "25+ messages")}</option>
                </select>
                <Toggle on={filters.wrote} onClick={() => setF({ wrote: !filters.wrote })} label={t("كتب لنا قبل كده", "Has written to us")} />
                <Toggle on={filters.waiting} onClick={() => setF({ waiting: !filters.waiting })} label={t("آخر رسالة منه (مستني رد)", "Last message is his (awaiting reply)")} />
                <select value={filters.sort} onChange={(e) => setF({ sort: e.target.value })} className="ms-auto rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold outline-none">
                  <option value="new">{t("الترتيب: آخر تواصل الأحدث", "Sort: most recent")}</option>
                  <option value="old">{t("الترتيب: الأقدم", "Sort: oldest")}</option>
                  <option value="most">{t("الترتيب: الأكتر رسايل", "Sort: most messages")}</option>
                  <option value="inbound">{t("الترتيب: الأكتر كلام منه", "Sort: wrote the most")}</option>
                </select>
                {activeFilterCount > 0 && (
                  <button type="button" onClick={() => { setSearchText(""); setF({ ...EMPTY_FILTERS, status: filters.status, sort: filters.sort }); }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 font-bold text-violet-700 hover:bg-[var(--mc-amber-soft)]">
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("شيلي الفلاتر", "Clear filters")}
                  </button>
                )}
              </div>
            </div>

            {selected.size > 0 && !viewOnly && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-violet-50 px-4 py-2.5 text-sm font-bold text-violet-800">
                <span className="inline-flex items-center gap-2">
                  <ListChecks className="h-4 w-4" />
                  {t(`محددة ${fmt(selected.size)} عميل`, `${fmt(selected.size)} selected`)}
                </span>
                <span className="flex gap-2">
                  <button type="button" onClick={() => setWizard({ fromSelection: true })} className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-extrabold text-white">
                    {t("وزّعي المحددين", "Distribute selected")}
                  </button>
                  <button type="button" onClick={() => setSelected(new Set())} className="rounded-lg px-2 py-1.5 text-xs font-bold hover:bg-white/60">
                    {t("إلغاء التحديد", "Clear")}
                  </button>
                </span>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] table-fixed text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-start text-[11px] font-extrabold uppercase tracking-wide text-slate-500">
                    <th className="w-11 px-4 py-3 text-start">
                      <input
                        type="checkbox"
                        disabled={viewOnly}
                        checked={allPageSelected && !viewOnly}
                        onChange={(e) => {
                          const next = new Set(selected);
                          freeOnPage.forEach((r) => (e.target.checked ? next.add(r.phone) : next.delete(r.phone)));
                          setSelected(next);
                        }}
                        className="h-4 w-4 accent-[#D99A3D] disabled:opacity-30"
                        title={viewOnly ? t("الباك أب ده للعرض بس", "This backup is view only") : t("حددي المتاحين في الصفحة دي", "Select the available ones on this page")}
                      />
                    </th>
                    <th className="w-[170px] px-2 py-3 text-start">{t("العميل", "Customer")}</th>
                    <th className="px-2 py-3 text-start">{t("آخر رسالة", "Last message")}</th>
                    <th className="w-[130px] px-2 py-3 text-start">{t("آخر تواصل", "Last contact")}</th>
                    <th className="w-[110px] px-2 py-3 text-start">{t("التفاعل", "Engagement")}</th>
                    <th className="w-[250px] px-4 py-3 text-start">{t("الحالة", "Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.phone} onClick={() => setChatPhone(r.phone)} className="cursor-pointer border-t border-slate-200 transition hover:bg-[var(--mc-amber-soft)]">
                      <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          disabled={viewOnly || !isFree(r)}
                          checked={!viewOnly && selected.has(r.phone)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(r.phone);
                            else next.delete(r.phone);
                            setSelected(next);
                          }}
                          className="h-4 w-4 accent-[#D99A3D] disabled:opacity-30"
                        />
                      </td>
                      <td className="px-2 py-3">
                        <p dir="ltr" className="whitespace-nowrap text-start font-extrabold tabular-nums text-slate-900">{fmtPhone(r.phone)}</p>
                        <p className="text-[11px] font-semibold text-slate-400">{summary?.countries.find((c) => c.cc === r.cc)?.label || ""}</p>
                      </td>
                      <td className="px-2 py-3">
                        <p className="truncate font-semibold text-slate-600">
                          {r.last_from_me ? <span className="text-violet-700">{`${who}: `}</span> : <span className="text-emerald-700">{t("العميل: ", "Customer: ")}</span>}
                          {lastLine(r, isAr)}
                        </p>
                      </td>
                      <td className="px-2 py-3">
                        <p className="whitespace-nowrap text-xs font-bold text-slate-700">{r.last_ts ? dateOf(r.last_ts, isAr) : "—"}</p>
                        <p className="text-[11px] font-semibold text-slate-400">{r.last_ts ? since(r.last_ts, t) : ""}</p>
                      </td>
                      <td className="px-2 py-3">
                        <p className="text-xs font-extrabold tabular-nums text-slate-700">{t(`${fmt(r.msgs)} رسالة`, `${fmt(r.msgs)} msgs`)}</p>
                        <p className="text-[11px] font-semibold text-slate-400">{t(`منه ${fmt(r.inbound)}`, `${fmt(r.inbound)} from him`)}</p>
                      </td>
                      <td className="overflow-hidden px-4 py-3">
                        <StatusChip r={r} t={t} viewOnly={viewOnly} />
                      </td>
                    </tr>
                  ))}
                  {!rows.length && !loadingRows && (
                    <tr>
                      <td colSpan={6} className="px-4 py-14 text-center text-sm font-bold text-slate-400">
                        {t("مفيش عملاء بالفلتر ده", "No customers match")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-xs font-bold text-slate-500">
              <span className="inline-flex items-center gap-2 tabular-nums">
                {loadingRows && <LoaderCircle className="h-3.5 w-3.5 animate-spin" />}
                {total ? t(`${fmt(offset + 1)}–${fmt(Math.min(offset + LIMIT, total))} من ${fmt(total)} عميل`, `${fmt(offset + 1)}–${fmt(Math.min(offset + LIMIT, total))} of ${fmt(total)}`) : ""}
              </span>
              <div className="flex gap-1.5">
                <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - LIMIT))} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-extrabold disabled:opacity-40">
                  {isAr ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronLeft className="h-3.5 w-3.5" />}
                  {t("السابق", "Prev")}
                </button>
                <button type="button" disabled={offset + LIMIT >= total} onClick={() => setOffset(offset + LIMIT)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-extrabold disabled:opacity-40">
                  {t("التالي", "Next")}
                  {isAr ? <ChevronLeft className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                </button>
              </div>
            </div>
          </section>

          {!viewOnly && <HistoryCard
            t={t}
            isAr={isAr}
            history={history}
            onUndo={async (b) => {
              const r = await post<{ ok?: boolean; error?: string; removed?: number; kept?: number; unscheduled?: number }>("/undo", { batch: b.id });
              if (!r.ok) {
                say(errText(r.error, t));
                return;
              }
              const back = (r.removed || 0) + (r.unscheduled || 0);
              say(
                r.kept
                  ? t(`اتراجعتي — ${fmt(back)} رجعوا متاحين، و${fmt(r.kept)} فضلوا مع الأخصائية لأنها بدأت تكلمهم`, `Undone — ${fmt(back)} available again; ${fmt(r.kept)} stay, already contacted`)
                  : t(`اتراجعتي — ${fmt(back)} عميل رجعوا متاحين`, `Undone — ${fmt(back)} customers available again`),
              );
              refreshAll();
            }}
          />}
        </>
      )}

      {wizard && summary && !viewOnly && (
        <DistributeWizard
          t={t}
          isAr={isAr}
          dir={dir}
          theme={theme}
          summary={summary}
          agents={agents}
          baseFilters={filters}
          phones={wizardPhones}
          onClose={() => setWizard(null)}
          onDone={(msg) => {
            setWizard(null);
            setSelected(new Set());
            say(msg);
            refreshAll();
          }}
        />
      )}

      {chatPhone && <ChatDialog t={t} isAr={isAr} dir={dir} theme={theme} brand={brand} viewOnly={viewOnly} who={who} phone={chatPhone} countries={summary?.countries || []} onClose={() => setChatPhone(null)} />}

      {toast &&
        typeof document !== "undefined" &&
        createPortal(
          <div className={theme ? "mc-redesign" : undefined} data-mc-theme={theme ?? undefined} style={{ display: "contents" }}>
            <div dir={dir} className="fixed bottom-6 left-1/2 z-[90] -translate-x-1/2 rounded-2xl bg-slate-900 px-5 py-3 text-sm font-extrabold text-white shadow-xl">
              {toast}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/* ------------------------------- page sections ---------------------------------- */

function Kpi({ label, value, note, icon, tint, valueClass, active, onClick }: { label: string; value: number | undefined; note: string; icon: ReactNode; tint: string; valueClass?: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-3xl border bg-white p-4 text-start shadow-sm transition ${active ? "border-violet-400 ring-2 ring-violet-300" : "border-slate-200 hover:border-violet-300"}`}>
      <div className="flex items-center gap-2">
        <span className={`flex h-7 w-7 items-center justify-center rounded-xl ${tint}`}>{icon}</span>
        <p className="text-xs font-extrabold text-slate-500">{label}</p>
      </div>
      <p className={`mt-2 text-3xl font-black tabular-nums ${valueClass || "text-slate-900"}`}>{value == null ? "…" : fmt(value)}</p>
      <p className="mt-1 text-[11px] font-semibold leading-5 text-slate-500">{note}</p>
    </button>
  );
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-bold transition ${on ? "border-violet-400 bg-violet-50 text-violet-700" : "border-slate-200 bg-slate-50 text-slate-600"}`}>
      <span className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${on ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300"}`}>{on && <CircleCheck className="h-3 w-3" />}</span>
      {label}
    </button>
  );
}

function HowItWorks({ t, tail, freeReply, onClose }: { t: Translate; tail: string; freeReply: boolean; onClose: () => void }) {
  const steps = [
    { n: "1", title: t("اختاري العملاء", "Pick the customers"), text: t("فلتري بالسنة أو البلد أو التفاعل، أو حددي عملاء بإيدك من الجدول. المتاحين بس (اللي مش على أي إيجنت) هما اللي بيتوزعوا.", "Filter by year, country or engagement, or tick customers in the table. Only those on no agent can be distributed.") },
    { n: "2", title: t("اختاري الأخصائيات وطريقة التقسيم", "Pick specialists and the split"), text: t("واحدة أو أكتر من أخصائيات ميلسا: بالتساوي، أو حسب الحمل (اللي عليها أقل تاخد أكتر)، أو عدد مخصوص لكل واحدة.", "One or more Melsya specialists: evenly, by load (the lightest gets more), or a number each.") },
    { n: "3", title: t("دلوقتي أو على دفعات", "Now or in daily batches"), text: t("يوصلوا مرة واحدة (لحد 1,000)، أو عدد ثابت لكل أخصائية كل يوم الساعة 9 الصبح بتوقيت السعودية لحد ما يخلصوا. بتراجعي كل حاجة قبل التأكيد.", "All at once (up to 1,000), or a fixed number per specialist every day at 9:00 Riyadh time until done. You review everything before confirming.") },
  ];
  const effects = [
    { icon: <MessageCircle className="h-4 w-4" />, text: t(`المحادثة بتظهر عندها في «المحادثات» على خط ميلسا (…${tail}) بكل الرسايل القديمة، وعليها علامة «غير مقروء»`, `The chat appears in her inbox on the Melsya line (…${tail}) with its full history, marked unread`) },
    { icon: <UserCheck className="h-4 w-4" />, text: t("العميل بيتسجل باسمها ويدخل في تقاريرها", "The customer is registered to her and counts in her reports") },
    { icon: <BellOff className="h-4 w-4" />, text: t("مفيش أي رسالة بتروح للعميل، ومفيش إشعارات", "Nothing is sent to the customer; no notifications") },
    { icon: <Undo2 className="h-4 w-4" />, text: t("بيقلّوا من المتاحين، ويتسجلوا في سجل التوزيع وتقدري تتراجعي (إلا اللي الأخصائية بدأت تكلمهم)", "They leave the available pool, are logged, and can be undone (except those she already contacted)") },
  ];
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900">
          <CircleHelp className="h-5 w-5 text-violet-600" />
          {t("إزاي الصفحة دي بتشتغل", "How this page works")}
        </h2>
        <button type="button" onClick={onClose} className="rounded-full p-1 text-slate-400 hover:text-slate-600" aria-label="close">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map((s) => (
          <div key={s.n} className="rounded-2xl bg-slate-50 p-4">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-violet-600 text-sm font-black text-white">{s.n}</span>
              <p className="font-extrabold text-slate-900">{s.title}</p>
            </div>
            <p className="mt-2 text-xs font-semibold leading-6 text-slate-600">{s.text}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs font-extrabold text-slate-500">{t("لما توزعي عميل:", "When you distribute a customer:")}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {effects.map((e, i) => (
          <div key={i} className="flex items-start gap-2 text-sm font-semibold text-slate-700">
            <span className="mt-0.5 text-emerald-600">{e.icon}</span>
            {e.text}
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-start gap-2 rounded-2xl bg-amber-50 p-3 text-xs font-bold leading-6 text-amber-900 ring-1 ring-amber-200">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        {freeReply
          ? t(
              "خط ميلسا مفتوح: الأخصائية تقدر تكلم العميل في أي وقت من نفس الرقم اللي يعرفه. الصور والفويسات القديمة نفسها موجودة على موبايل ميلسا بس، فبتظهر في الشات كعلامة (📷 صورة، 🎤 رسالة صوتية) مع الكلام اللي اتكتب عليها.",
              "The Melsya line is open: she can message the customer anytime from the number they know. The old photos and voice notes themselves stay on Melsya's phone, so the chat shows them as a label (📷 Photo, 🎤 Voice note) with their caption.",
            )
          : t(
              "خط ميلسا دلوقتي «رد بس»: الأخصائية بتشوف الشات كامل وبترد أول ما العميل يكتب.",
              "The Melsya line is reply-only: she sees the full chat and answers once the customer writes.",
            )}
      </div>
    </section>
  );
}

function YearsCard({ t, years, activeYear, onPick, viewOnly = false }: { t: Translate; years: YearRow[]; activeYear: string; onPick: (y: string) => void; viewOnly?: boolean }) {
  const max = Math.max(1, ...years.map((y) => y.total));
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-extrabold text-slate-900">
            <CalendarDays className="h-5 w-5 text-violet-600" />
            {t("العملاء حسب آخر تواصل", "Customers by last contact")}
          </h3>
          <p className="mt-0.5 text-xs font-semibold text-slate-500">{t("دوسي على سنة عشان الجدول يعرض عملاءها بس", "Click a year to filter the table")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--mc-amber-fill, #D99A3D)" }} />{viewOnly ? t("مش على إيجنت", "On no agent") : t("متاح", "Available")}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />{t("عليه إيجنت", "With agent")}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />{t("اتوزع", "Distributed")}</span>
        </div>
      </div>
      <div className="mt-4 space-y-1.5">
        {years.map((y) => {
          const on = activeYear === y.year;
          const w = (n: number) => `${(n / max) * 100}%`;
          return (
            <button
              key={y.year}
              type="button"
              onClick={() => onPick(y.year)}
              title={t(`${y.year}: ${fmt(y.total)} عميل — ${fmt(y.free)} متاح، ${fmt(y.owned)} عليهم إيجنت، ${fmt(y.given)} اتوزعوا`, `${y.year}: ${fmt(y.total)} — ${fmt(y.free)} available, ${fmt(y.owned)} with agent, ${fmt(y.given)} distributed`)}
              className={`grid w-full grid-cols-[44px_minmax(0,1fr)_150px] items-center gap-3 rounded-xl px-2 py-1.5 text-start transition ${on ? "bg-violet-50 ring-1 ring-violet-300" : "hover:bg-[var(--mc-amber-soft)]"}`}
            >
              <span className="text-sm font-extrabold tabular-nums text-slate-700">{y.year}</span>
              <span className="flex h-3 overflow-hidden rounded-full bg-slate-100">
                <span className="h-full" style={{ width: w(y.free), background: "var(--mc-amber-fill, #D99A3D)" }} />
                {y.owned > 0 && <span className="h-full bg-sky-400" style={{ width: `max(${w(y.owned)}, 2px)` }} />}
                {y.given > 0 && <span className="h-full bg-emerald-500" style={{ width: `max(${w(y.given)}, 2px)` }} />}
              </span>
              <span className="whitespace-nowrap text-end text-xs font-bold tabular-nums text-slate-500">
                <span className="font-extrabold text-slate-800">{fmt(y.total)}</span> · {viewOnly ? t(`${fmt(y.owned)} عليهم إيجنت`, `${fmt(y.owned)} with agent`) : t(`${fmt(y.free)} متاح`, `${fmt(y.free)} free`)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function AgentsCard({ t, agents }: { t: Translate; agents: Agent[] }) {
  const max = Math.max(1, ...agents.map((a) => a.total + a.scheduled));
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-extrabold text-slate-900">
            <Users className="h-5 w-5 text-violet-600" />
            {t("أخصائيات ميلسا", "Melsya specialists")}
          </h3>
          <p className="mt-0.5 text-xs font-semibold text-slate-500">{t("عليها دلوقتي + اللي جالها من الأرشيف + المجدول", "Current + from the archive + scheduled")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />{t("دلوقتي", "Current")}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />{t("من الأرشيف", "Archive")}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-amber-300" />{t("مجدول", "Scheduled")}</span>
        </div>
      </div>
      <div className="mt-4 space-y-2.5">
        {agents.map((a) => {
          const off = a.status !== "active";
          const w = (n: number) => `${(n / max) * 100}%`;
          return (
            <div key={a.username} className={off ? "opacity-50" : ""}>
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black" style={{ background: "var(--mc-amber-soft, rgba(217,154,61,.18))", color: "var(--mc-amber, #9C6425)" }}>
                    {a.name.slice(0, 1)}
                  </span>
                  <span dir="auto" className="truncate text-sm font-extrabold text-slate-800">{a.name}</span>
                  {off && <span className="shrink-0 rounded-full bg-slate-100 px-2 text-[10px] font-bold text-slate-500">{t("موقوفة", "Paused")}</span>}
                </span>
                <span className="shrink-0 text-xs font-bold tabular-nums text-slate-500">
                  <span className="font-extrabold text-slate-800">{fmt(a.total)}</span>
                  {a.given ? t(` · +${fmt(a.given)} أرشيف`, ` · +${fmt(a.given)} archive`) : ""}
                  {a.scheduled ? t(` · ${fmt(a.scheduled)} مجدول`, ` · ${fmt(a.scheduled)} sched.`) : ""}
                </span>
              </div>
              <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-slate-100">
                <span className="h-full bg-slate-300" style={{ width: w(a.current) }} />
                <span className="h-full bg-emerald-500" style={{ width: w(a.given) }} />
                <span className="h-full bg-amber-300" style={{ width: w(a.scheduled) }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function HistoryCard({ t, isAr, history, onUndo }: { t: Translate; isAr: boolean; history: Batch[]; onUndo: (b: Batch) => Promise<void> }) {
  // Undo asks twice: the first click arms it for a few seconds.
  const [armed, setArmed] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  useEffect(() => {
    if (armed == null) return;
    const id = window.setTimeout(() => setArmed(null), 5000);
    return () => window.clearTimeout(id);
  }, [armed]);
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="flex items-center gap-2 font-extrabold text-slate-900">
        <Clock className="h-5 w-5 text-violet-600" />
        {t("سجل التوزيع", "Distribution log")}
      </h3>
      {!history.length ? (
        <p className="mt-3 text-sm font-semibold text-slate-400">{t("لسه مفيش توزيع. أول دفعة توزعيها هتظهر هنا ومعاها زرار تراجع.", "Nothing distributed yet. Each batch shows here with an undo button.")}</p>
      ) : (
        <div className="mt-3 divide-y divide-slate-100">
          {history.map((b) => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-extrabold text-slate-900">
                  {b.label || t(`دفعة #${b.id}`, `Batch #${b.id}`)}
                  <span className="ms-2 text-sm font-bold text-slate-500">{t(`${fmt(b.n)} عميل`, `${fmt(b.n)} customers`)}</span>
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-500">
                  {ago(b.at, t, isAr)} · {t(`بواسطة ${b.by}`, `by ${b.by}`)} ·{" "}
                  {b.mode === "daily" ? t(`على دفعات: ${b.per_day} لكل أخصائية في اليوم`, `daily: ${b.per_day} per specialist`) : t("مرة واحدة", "all at once")} ·{" "}
                  {b.split === "load" ? t("حسب الحمل", "by load") : b.split === "custom" ? t("أرقام مخصوصة", "custom") : t("بالتساوي", "evenly")}
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {b.agents.filter((a) => a.n).map((a) => (
                    <span key={a.username} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                      {a.name} · {fmt(a.n)}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-end text-[11px] font-bold text-slate-500">
                  {b.undone || !b.left ? (
                    <p className="text-slate-500">{t("اتلغت — رجعوا متاحين", "Undone — available again")}</p>
                  ) : (
                    <>
                      <p className="text-emerald-700">{t(`وصلهم ${fmt(b.given)}`, `${fmt(b.given)} delivered`)}</p>
                      {b.scheduled > 0 && <p className="text-amber-700">{t(`${fmt(b.scheduled)} مجدولين`, `${fmt(b.scheduled)} scheduled`)}</p>}
                      {(b.kept || 0) > 0 && (
                        <p className="text-sky-700" title={t("كانوا اتسجلوا على حد قبل ما يوصلوا، ففضلوا عنده", "They had an agent by delivery time and stayed with them")}>
                          {t(`${fmt(b.kept || 0)} كانوا اتسجلوا على حد`, `${fmt(b.kept || 0)} already had an agent`)}
                        </p>
                      )}
                    </>
                  )}
                </div>
                {!b.undone && (b.left ?? 1) > 0 && (
                  <button
                    type="button"
                    disabled={busy === b.id}
                    onClick={async () => {
                      if (armed !== b.id) {
                        setArmed(b.id);
                        return;
                      }
                      setArmed(null);
                      setBusy(b.id);
                      await onUndo(b);
                      setBusy(null);
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-extrabold ring-1 disabled:opacity-50 ${armed === b.id ? "bg-rose-600 text-white ring-rose-600" : "text-rose-600 ring-rose-200 hover:bg-rose-50"}`}
                  >
                    {busy === b.id ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                    {armed === b.id ? t("متأكدة؟ دوسي تاني", "Sure? Click again") : t("تراجع", "Undo")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ComingSoon({ t, name, line }: { t: Translate; name: string; line: string }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-10 text-center shadow-sm">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
        <Archive className="h-7 w-7" />
      </div>
      <h2 className="mt-4 text-xl font-extrabold text-slate-900">{t(`لسه مفيش باك أب لـ ${name}`, `No ${name} backup yet`)}</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm font-semibold leading-7 text-slate-600">
        {t(
          "أول ما نسحب الباك أب من موبايل الخط ونفكه، العملاء هيظهروا هنا بنفس الشكل، وتقدري توزعيهم على الأخصائيات بنفس الطريقة.",
          "Once the line's phone backup is pulled and decrypted, its customers appear here the same way and can be distributed the same way.",
        )}
      </p>
      <div className="mx-auto mt-5 max-w-xs text-start">
        <div className="rounded-2xl bg-slate-50 p-3">
          <p className="text-[11px] font-extrabold text-slate-500">{t("الخط على السيستم", "Line in the system")}</p>
          <p className="mt-1 inline-flex items-center gap-1.5 font-extrabold text-emerald-700">
            <Smartphone className="h-4 w-4" />
            {line}
          </p>
        </div>
      </div>
    </section>
  );
}

/* -------------------------------- the wizard ------------------------------------ */

function DistributeWizard({
  t,
  isAr,
  dir,
  theme,
  summary,
  agents,
  baseFilters,
  phones,
  onClose,
  onDone,
}: {
  t: Translate;
  isAr: boolean;
  dir: string;
  theme: string | null;
  summary: Summary;
  agents: Agent[];
  baseFilters: Filters;
  phones: string[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const bySelection = phones.length > 0;
  const [step, setStep] = useState(0);
  const [f, setF] = useState<Filters>({ ...baseFilters, status: "free", sort: baseFilters.sort === "old" ? "new" : baseFilters.sort });
  const [count, setCount] = useState(bySelection ? phones.length : 50);
  const [matching, setMatching] = useState<number | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [split, setSplit] = useState<"equal" | "load" | "custom">("equal");
  const [custom, setCustom] = useState<Record<string, number>>({});
  const [mode, setMode] = useState<"now" | "daily">("now");
  const [perDay, setPerDay] = useState(10);
  const [label, setLabel] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  // While a big "now" batch is being handed over in rounds: delivered so far / total.
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const active = agents.filter((a) => a.status === "active");
  const customTotal = picked.reduce((s, u) => s + (custom[u] || 0), 0);
  const want = bySelection ? phones.length : split === "custom" ? customTotal : count;

  useEffect(() => {
    if (bySelection) return;
    const id = window.setTimeout(async () => {
      const r = await post<{ free?: number }>("/count", { filters: f });
      setMatching(typeof r.free === "number" ? r.free : null);
    }, 250);
    return () => window.clearTimeout(id);
  }, [f, bySelection]);

  const body = useMemo(
    () => ({
      ...(bySelection ? { phones } : { filters: f, count }),
      agents: picked,
      split,
      custom,
      schedule: { mode, per_day: perDay },
      label,
    }),
    [bySelection, phones, f, count, picked, split, custom, mode, perDay, label],
  );

  useEffect(() => {
    if (step !== 3) return;
    setPlan(null);
    void post<Plan>("/plan", body).then((p) => setPlan(p && (p.error || Array.isArray(p.agents)) ? (p.error ? { ...p, error: errText(p.error, t) } : p) : { ...(p || {}), error: errText(undefined, t) } as Plan));
  }, [step, body, t]);

  const steps = [
    { key: 0, label: t("العملاء", "Customers"), icon: <Search className="h-4 w-4" /> },
    { key: 1, label: t("الأخصائيات", "Specialists"), icon: <Users className="h-4 w-4" /> },
    { key: 2, label: t("التوقيت", "Timing"), icon: <Clock className="h-4 w-4" /> },
    { key: 3, label: t("المراجعة", "Review"), icon: <ListChecks className="h-4 w-4" /> },
  ];
  const canNext =
    step === 0 ? bySelection || (count > 0 && (matching ?? 1) > 0) : step === 1 ? picked.length > 0 && want > 0 : step === 2 ? mode === "now" || perDay > 0 : false;

  const confirm = async () => {
    setBusy(true);
    const r = await post<DistributeResult>("/distribute", body);
    if (r.error || !r.ok || !r.batch) {
      setBusy(false);
      setPlan((p) => (p ? { ...p, error: errText(r.error, t) } : p));
      return;
    }
    // A big batch is handed over in rounds; keep asking until nothing due is left.
    let delivered = r.delivered || 0;
    let kept = r.kept || 0;
    let remaining = r.remaining || 0;
    const n = r.n || 0;
    let stalled = 0;
    while (remaining > 0 && stalled < 3) {
      setProgress({ done: delivered + kept, total: delivered + kept + remaining });
      const d = await post<DistributeResult>("/deliver", { batch: r.batch });
      if (d.error || !d.ok) {
        stalled += 1;
        continue;
      }
      const moved = (d.delivered || 0) + (d.kept || 0) + (d.returned || 0);
      delivered += d.delivered || 0;
      kept += d.kept || 0;
      remaining = d.remaining || 0;
      if (!moved) stalled += 1;
    }
    setBusy(false);
    setProgress(null);
    const names = (r.agents || []).filter((a) => a.n).map((a) => a.name).join(isAr ? "، " : ", ");
    const scheduled = Math.max(0, n - delivered - kept - remaining - (r.returned || 0));
    const parts = [
      mode === "daily"
        ? t(`اتوزع ${fmt(n)} عميل على ${names}: ${fmt(delivered)} وصلوا النهارده و${fmt(scheduled)} على الأيام الجاية`, `${fmt(n)} customers to ${names}: ${fmt(delivered)} today, ${fmt(scheduled)} on the coming days`)
        : t(`اتوزع ${fmt(delivered)} عميل على ${names}`, `${fmt(delivered)} customers distributed to ${names}`),
    ];
    if (kept) parts.push(t(`${fmt(kept)} كانوا اتسجلوا على حد في نفس اللحظة ففضلوا عنده`, `${fmt(kept)} had just got an agent and stayed`));
    if (remaining) parts.push(t(`${fmt(remaining)} لسه بيتوصلوا وهيكملوا لوحدهم خلال دقايق`, `${fmt(remaining)} still on their way — they finish on their own within minutes`));
    onDone(parts.join(" • "));
  };

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <button type="button" disabled={busy} onClick={step === 0 ? onClose : () => setStep(step - 1)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-extrabold text-slate-600 disabled:opacity-40">
        {step === 0 ? t("إلغاء", "Cancel") : t("رجوع", "Back")}
      </button>
      {step < 3 ? (
        <button type="button" disabled={!canNext} onClick={() => setStep(step + 1)} className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-extrabold text-white disabled:opacity-40">
          {t("التالي", "Next")}
        </button>
      ) : (
        <button type="button" disabled={!plan || !!plan.error || busy || !plan.total} onClick={confirm} className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2 text-sm font-extrabold text-white disabled:opacity-40">
          {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {busy && progress
            ? t(`بيتوصلوا… ${fmt(progress.done)} من ${fmt(progress.total)}`, `Handing over… ${fmt(progress.done)} of ${fmt(progress.total)}`)
            : busy
              ? t("بيتوزعوا…", "Distributing…")
              : plan?.total
                ? t(`أكّدي توزيع ${fmt(plan.total)} عميل`, `Confirm ${fmt(plan.total)} customers`)
                : t("أكّدي", "Confirm")}
        </button>
      )}
    </div>
  );

  return (
    <Dialog theme={theme} dir={dir} size="xl" onClose={onClose} title={t("توزيع عملاء من الأرشيف", "Distribute archive customers")} subtitle={t("على أخصائيات ميلسا — بالرقم والشات كامل", "To Melsya specialists — number and full chat")} footer={footer}>
      {/* stepper */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-3">
        {steps.map((s, i) => (
          <div key={s.key} className="flex items-center gap-2">
            <button
              type="button"
              disabled={s.key > step}
              onClick={() => setStep(s.key)}
              className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-extrabold ${s.key === step ? "bg-violet-600 text-white" : s.key < step ? "bg-white text-violet-700" : "text-slate-400"}`}
            >
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${s.key === step ? "bg-white/30" : s.key < step ? "bg-violet-100" : "bg-slate-100"}`}>{s.key < step ? "✓" : i + 1}</span>
              {s.label}
            </button>
            {i < steps.length - 1 && <span className="h-px w-5 bg-slate-200" />}
          </div>
        ))}
      </div>

      <div className="p-5">
        {step === 0 &&
          (bySelection ? (
            <div className="rounded-2xl bg-violet-50 p-4 text-sm font-bold text-violet-800">
              {t(`هتوزعي العملاء اللي حددتيهم من الجدول بالظبط: ${fmt(phones.length)} عميل.`, `You'll distribute exactly the ${fmt(phones.length)} customers you ticked.`)}
            </div>
          ) : (
            <div className="space-y-5">
              <Field label={t("آخر تواصل", "Last contact")} hint={t("سنة معيّنة أو من تاريخ لتاريخ", "A year, or a date range")}>
                <div className="flex flex-wrap items-center gap-2">
                  <select value={f.year} onChange={(e) => setF({ ...f, year: e.target.value, from: "", to: "" })} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold outline-none">
                    <option value="">{t("كل السنين", "All years")}</option>
                    {summary.years.map((y) => (
                      <option key={y.year} value={y.year}>
                        {y.year} · {t(`${fmt(y.free)} متاح`, `${fmt(y.free)} free`)}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs font-bold text-slate-400">{t("أو", "or")}</span>
                  <input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, year: "" })} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-bold outline-none" />
                  <span className="text-xs font-bold text-slate-400">{t("لـ", "to")}</span>
                  <input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value, year: "" })} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-bold outline-none" />
                </div>
              </Field>
              <div className="grid gap-5 md:grid-cols-2">
                <Field label={t("البلد", "Country")} icon={<Globe className="h-4 w-4" />}>
                  <select value={f.cc} onChange={(e) => setF({ ...f, cc: e.target.value })} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold outline-none">
                    <option value="">{t("كل البلاد", "All countries")}</option>
                    {summary.countries.map((c) => (
                      <option key={c.cc} value={c.cc}>
                        {c.label} · {t(`${fmt(c.free)} متاح`, `${fmt(c.free)} free`)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t("الأولوية", "Priority")} hint={t("مين ياخد الدور الأول لو المتاح أكتر من العدد", "Who goes first when more match than you need")}>
                  <Segmented
                    size="sm"
                    value={f.sort}
                    onChange={(v) => setF({ ...f, sort: v })}
                    options={[
                      { value: "new", label: t("الأحدث تواصل", "Most recent") },
                      { value: "inbound", label: t("الأكتر تفاعل", "Most engaged") },
                      { value: "random", label: t("عشوائي", "Random") },
                    ]}
                  />
                </Field>
              </div>
              <Field label={t("التفاعل", "Engagement")}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Toggle on={f.wrote} onClick={() => setF({ ...f, wrote: !f.wrote })} label={t("كتب لنا قبل كده", "Has written to us")} />
                  <Toggle on={f.waiting} onClick={() => setF({ ...f, waiting: !f.waiting })} label={t("آخر رسالة منه (مستني رد)", "Awaiting our reply")} />
                  <select value={String(f.min_msgs)} onChange={(e) => setF({ ...f, min_msgs: Number(e.target.value) })} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-bold outline-none">
                    <option value="0">{t("أي عدد رسايل", "Any message count")}</option>
                    <option value="3">{t("3 رسايل وأكتر", "3+ messages")}</option>
                    <option value="5">{t("5 رسايل وأكتر", "5+ messages")}</option>
                    <option value="10">{t("10 رسايل وأكتر", "10+ messages")}</option>
                  </select>
                </div>
              </Field>
              <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div>
                  <p className="text-xs font-extrabold text-slate-500">{t("متاح بالاختيار ده", "Available with these filters")}</p>
                  <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{matching == null ? "…" : fmt(matching)}</p>
                  <p className="text-[11px] font-semibold text-slate-500">{t("عميل مش على أي إيجنت", "customers on no agent")}</p>
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-extrabold text-slate-500">{t("هتوزعي كام منهم؟", "How many to distribute?")}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input type="number" min={1} max={5000} value={count} onChange={(e) => setCount(Math.max(0, Number(e.target.value)))} className="w-24 rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-lg font-black tabular-nums outline-none ring-violet-300 focus:ring-2" />
                    {[25, 50, 100, 250].map((n) => (
                      <button key={n} type="button" onClick={() => setCount(n)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-extrabold tabular-nums ${count === n ? "border-violet-400 bg-violet-50 text-violet-700" : "border-slate-200 bg-white text-slate-600"}`}>
                        {n}
                      </button>
                    ))}
                    {matching != null && matching > 0 && matching <= 5000 && (
                      <button type="button" onClick={() => setCount(matching)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-extrabold ${count === matching ? "border-violet-400 bg-violet-50 text-violet-700" : "border-slate-200 bg-white text-slate-600"}`}>
                        {t(`الكل (${fmt(matching)})`, `All (${fmt(matching)})`)}
                      </button>
                    )}
                  </div>
                  {matching != null && count > matching && <p className="mt-1.5 text-[11px] font-bold text-amber-700">{t(`المتاح ${fmt(matching)} بس — هيتوزعوا كلهم`, `Only ${fmt(matching)} available — all will go`)}</p>}
                </div>
              </div>
            </div>
          ))}

        {step === 1 && (
          <div className="space-y-5">
            <Field label={t("على مين؟", "To whom?")} hint={t("أخصائية واحدة أو أكتر من براند ميلسا", "One or more Melsya specialists")}>
              <div className="mb-2 flex gap-2 text-xs">
                <button type="button" onClick={() => setPicked(active.map((a) => a.username))} className="rounded-lg px-2 py-1 font-extrabold text-violet-700 hover:bg-[var(--mc-amber-soft)]">
                  {t("اختاري الكل", "Select all")}
                </button>
                {picked.length > 0 && (
                  <button type="button" onClick={() => setPicked([])} className="rounded-lg px-2 py-1 font-bold text-slate-500 hover:bg-[var(--mc-amber-soft)]">
                    {t("شيلي الاختيار", "Clear")}
                  </button>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {agents.map((a) => {
                  const off = a.status !== "active";
                  const on = picked.includes(a.username);
                  return (
                    <button
                      key={a.username}
                      type="button"
                      disabled={off}
                      onClick={() => setPicked(on ? picked.filter((u) => u !== a.username) : [...picked, a.username])}
                      className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-start transition ${off ? "cursor-not-allowed border-slate-200 opacity-50" : on ? "border-violet-400 bg-violet-50 ring-2 ring-violet-300" : "border-slate-200 hover:border-violet-300"}`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 ${on ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300"}`}>{on && <CircleCheck className="h-3.5 w-3.5" />}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-extrabold text-slate-900">{a.name}</span>
                          <span className="block text-[11px] font-semibold text-slate-500">{off ? t("موقوفة — مش بتستلم", "Paused — not receiving") : t(`عليها ${fmt(a.total)} عميل${a.scheduled ? ` • ${fmt(a.scheduled)} مجدول` : ""}`, `${fmt(a.total)} customers${a.scheduled ? ` • ${fmt(a.scheduled)} scheduled` : ""}`)}</span>
                        </span>
                      </span>
                      {on && split === "custom" && !bySelection && (
                        <input
                          type="number"
                          min={0}
                          value={custom[a.username] ?? ""}
                          placeholder="0"
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setCustom({ ...custom, [a.username]: Math.max(0, Number(e.target.value)) })}
                          className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-sm font-black tabular-nums outline-none ring-violet-300 focus:ring-2"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </Field>
            <Field label={t("طريقة التقسيم", "How to split")}>
              <div className="grid gap-2 sm:grid-cols-3">
                <Choice on={split === "equal"} onClick={() => setSplit("equal")} icon={<Split className="h-4 w-4" />} title={t("بالتساوي", "Evenly")} text={t("كل واحدة نفس العدد", "Same number each")} />
                <Choice on={split === "load"} onClick={() => setSplit("load")} icon={<Scale className="h-4 w-4" />} title={t("حسب الحمل", "By load")} text={t("اللي عليها أقل تاخد أكتر لحد ما يتساووا", "The lightest gets more until they even out")} />
                <Choice on={split === "custom"} onClick={() => setSplit("custom")} disabled={bySelection} icon={<SlidersHorizontal className="h-4 w-4" />} title={t("أرقام مخصوصة", "Custom")} text={t("تكتبي عدد لكل واحدة", "Type a number for each")} />
              </div>
              {split === "custom" && !bySelection && <p className="mt-2 text-xs font-bold text-slate-500">{t(`الإجمالي: ${fmt(customTotal)} عميل`, `Total: ${fmt(customTotal)}`)}</p>}
            </Field>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <Field label={t("إمتى يوصلوا؟", "When do they arrive?")}>
              <div className="grid gap-2 sm:grid-cols-2">
                <Choice on={mode === "now"} onClick={() => setMode("now")} icon={<Send className="h-4 w-4" />} title={t("دلوقتي مرة واحدة", "Now, all at once")} text={t("كل العملاء يظهروا عندهم في المحادثات فورًا (لحد 1,000 عميل)", "Everyone shows up in their inbox right away (up to 1,000)")} />
                <Choice on={mode === "daily"} onClick={() => setMode("daily")} icon={<CalendarDays className="h-4 w-4" />} title={t("على دفعات يومية", "Daily batches")} text={t("أول دفعة النهارده، وبعدها عدد ثابت لكل أخصائية كل يوم 9 الصبح بتوقيت السعودية لحد ما يخلصوا — أريح ليها وللخط", "The first batch today, then a fixed number per specialist every day at 9:00 Riyadh time until done — easier on her and on the line")} />
              </div>
            </Field>
            {mode === "daily" && (
              <Field label={t("كام عميل لكل أخصائية في اليوم؟", "Customers per specialist per day")}>
                <div className="flex flex-wrap items-center gap-2">
                  <input type="number" min={1} max={50} value={perDay} onChange={(e) => setPerDay(Math.min(50, Math.max(1, Number(e.target.value) || 1)))} className="w-20 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center text-lg font-black tabular-nums outline-none" />
                  {[5, 10, 20, 30].map((n) => (
                    <button key={n} type="button" onClick={() => setPerDay(n)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-extrabold ${perDay === n ? "border-violet-400 bg-violet-50 text-violet-700" : "border-slate-200 text-slate-600"}`}>
                      {n}
                    </button>
                  ))}
                </div>
              </Field>
            )}
            <Field label={t("اسم الدفعة (اختياري)", "Batch name (optional)")} hint={t("بيظهر في سجل التوزيع", "Shown in the log")}>
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t("مثلاً: عملاء 2026 اللي كتبوا لنا", "e.g. 2026 customers who wrote to us")} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold outline-none ring-violet-300 focus:ring-2" />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            {!plan ? (
              <div className="flex min-h-[200px] items-center justify-center text-slate-500">
                <LoaderCircle className="h-6 w-6 animate-spin" />
              </div>
            ) : plan.error ? (
              <div className="rounded-2xl bg-rose-50 p-4 text-sm font-bold text-rose-700 ring-1 ring-rose-200">{plan.error}</div>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <ReviewStat label={t("هيتوزع", "Will go")} value={t(`${fmt(plan.total)} عميل`, `${fmt(plan.total)} customers`)} note={want > plan.total ? t(`طلبتي ${fmt(want)} — المتاح ${fmt(plan.total)} بس`, `Asked ${fmt(want)} — only ${fmt(plan.total)} available`) : ""} />
                  <ReviewStat label={t("آخر تواصل معاهم", "Their last contact")} value={`${monthOf(plan.range.min, isAr)} – ${monthOf(plan.range.max, isAr)}`} note={t(`${fmt(plan.with_inbound)} منهم كتبوا لنا قبل كده`, `${fmt(plan.with_inbound)} have written to us`)} />
                  <ReviewStat label={t("التوقيت", "Timing")} value={mode === "daily" ? t(`على ${plan.days} يوم`, `over ${plan.days} days`) : t("دلوقتي", "Now")} note={mode === "daily" ? t(`${perDay} لكل أخصائية في اليوم`, `${perDay} per specialist per day`) : t("مرة واحدة", "all at once")} />
                </div>
                <div className="overflow-hidden rounded-2xl border border-slate-200">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-[11px] font-extrabold text-slate-500">
                        <th className="px-3 py-2 text-start">{t("الأخصائية", "Specialist")}</th>
                        <th className="px-3 py-2 text-start">{t("هتاخد", "Gets")}</th>
                        <th className="px-3 py-2 text-start">{t("عليها قبل ← بعد", "Before → after")}</th>
                        <th className="px-3 py-2 text-start">{mode === "daily" ? t("أول يوم / الأيام", "Day 1 / days") : t("توصل", "Arrives")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.agents.map((a) => (
                        <tr key={a.username} className="border-t border-slate-200">
                          <td className="px-3 py-2.5 font-extrabold text-slate-900">{a.name}</td>
                          <td className="px-3 py-2.5 font-black tabular-nums text-violet-700"><span dir="ltr">+{fmt(a.n)}</span></td>
                          <td className="px-3 py-2.5 font-bold tabular-nums text-slate-600">
                            {fmt(a.before)} ← <span className="text-slate-900">{fmt(a.after)}</span>
                          </td>
                          <td className="px-3 py-2.5 text-xs font-bold text-slate-600">{mode === "daily" ? t(`${fmt(a.first_day)} النهارده • ${a.days} يوم`, `${fmt(a.first_day)} today • ${a.days} days`) : t("دلوقتي", "now")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="grid gap-2 rounded-2xl bg-slate-50 p-4 text-sm font-semibold text-slate-700 sm:grid-cols-2">
                  <p className="flex items-start gap-2"><MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t(`الشات كامل بيظهر عندها على خط ميلسا (…${summary.line.tail})`, `The full chat shows in her inbox on the Melsya line (…${summary.line.tail})`)}</p>
                  <p className="flex items-start gap-2"><UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t("العميل بيتسجل باسمها", "The customer is registered to her")}</p>
                  <p className="flex items-start gap-2"><BellOff className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t("مفيش رسالة بتروح للعميل", "Nothing is sent to the customer")}</p>
                  <p className="flex items-start gap-2"><Undo2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{t("تقدري تتراجعي من سجل التوزيع", "Undo from the log at any time")}</p>
                </div>
                <details className="rounded-2xl border border-slate-200 p-3">
                  <summary className="cursor-pointer text-xs font-extrabold text-slate-600">{t(`أول ${Math.min(plan.sample.length, 30)} عميل في الدفعة`, `First ${Math.min(plan.sample.length, 30)} customers`)}</summary>
                  <div className="mt-2 grid gap-1 sm:grid-cols-2">
                    {plan.sample.map((s) => (
                      <div key={s.phone} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs font-bold">
                        <span dir="ltr" className="tabular-nums text-slate-900">{fmtPhone(s.phone)}</span>
                        <span className="truncate text-slate-500">{agents.find((a) => a.username === s.agent)?.name}{s.day ? t(` · يوم ${s.day + 1}`, ` · day ${s.day + 1}`) : ""}</span>
                      </div>
                    ))}
                  </div>
                </details>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Field({ label, hint, icon, children }: { label: string; hint?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 text-sm font-extrabold text-slate-900">
        {icon}
        {label}
        {hint && <span className="text-xs font-semibold text-slate-400">— {hint}</span>}
      </p>
      {children}
    </div>
  );
}

function Choice({ on, onClick, icon, title, text, disabled }: { on: boolean; onClick: () => void; icon: ReactNode; title: string; text: string; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className={`rounded-2xl border p-3 text-start transition disabled:opacity-40 ${on ? "border-violet-400 bg-violet-50 ring-2 ring-violet-300" : "border-slate-200 hover:border-violet-300"}`}>
      <p className={`flex items-center gap-2 text-sm font-extrabold ${on ? "text-violet-700" : "text-slate-900"}`}>
        {icon}
        {title}
      </p>
      <p className="mt-1 text-xs font-semibold leading-5 text-slate-500">{text}</p>
    </button>
  );
}

function ReviewStat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 p-3">
      <p className="text-[11px] font-extrabold text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-black text-slate-900">{value}</p>
      {note && <p className="mt-0.5 text-[11px] font-bold text-amber-700">{note}</p>}
    </div>
  );
}

/* --------------------------------- chat preview --------------------------------- */

function ChatDialog({
  t,
  isAr,
  dir,
  theme,
  brand,
  viewOnly,
  who,
  phone,
  countries,
  onClose,
}: {
  t: Translate;
  isAr: boolean;
  dir: string;
  theme: string | null;
  brand: string;
  viewOnly: boolean;
  who: string;
  phone: string;
  countries: CountryRow[];
  onClose: () => void;
}) {
  const [data, setData] = useState<{ customer: PoolRow; items: ChatMsg[]; more: boolean } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const keepFromBottom = useRef<number | null>(null);
  const bq = `brand=${encodeURIComponent(brand)}`;

  useEffect(() => {
    void get<{ customer: PoolRow; items: ChatMsg[]; more: boolean; error?: string }>(`/chat?${bq}&phone=${phone}`).then((d) => {
      keepFromBottom.current = 0;
      setData(Array.isArray(d.items) ? d : { customer: d.customer, items: [], more: false });
    });
  }, [phone, bq]);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || keepFromBottom.current == null) return;
    el.scrollTop = el.scrollHeight - keepFromBottom.current;
    keepFromBottom.current = null;
  }, [data]);

  const older = async () => {
    if (!data?.items.length) return;
    const d = await get<{ items: ChatMsg[]; more: boolean }>(`/chat?${bq}&phone=${phone}&before=${data.items[0].ts}`);
    if (!Array.isArray(d.items)) return;
    const el = bodyRef.current;
    keepFromBottom.current = el ? el.scrollHeight - el.scrollTop : 0;
    setData({ ...data, items: [...d.items, ...data.items], more: d.more });
  };

  const c = data?.customer;
  let lastDay = "";
  return (
    <Dialog
      theme={theme}
      dir={dir}
      size="lg"
      onClose={onClose}
      title={<span dir="ltr" className="tabular-nums">{fmtPhone(phone)}</span>}
      subtitle={
        c ? (
          <div className="flex flex-wrap items-center gap-2">
            <span>{countries.find((x) => x.cc === c.cc)?.label}</span>·<span>{t(`${fmt(c.msgs)} رسالة (منه ${fmt(c.inbound)})`, `${fmt(c.msgs)} messages (${fmt(c.inbound)} from him)`)}</span>·
            <span>{c.first_ts ? `${monthOf(c.first_ts, isAr)} – ${monthOf(c.last_ts, isAr)}` : ""}</span>
            <StatusChip r={c} t={t} viewOnly={viewOnly} />
          </div>
        ) : null
      }
      footer={
        <p className="text-[11px] font-semibold leading-5 text-slate-500">
          {viewOnly
            ? t(`دي المحادثة زي ما هي على موبايل ${who} — للعرض بس.`, `The chat as it is on ${who}'s phone — view only.`)
            : t("دي نفس المحادثة اللي الأخصائية هتلاقيها في «المحادثات» بعد التوزيع — على خط ميلسا.", "This is the chat the specialist will find in her inbox after distribution — on the Melsya line.")}
        </p>
      }
    >
      <div ref={bodyRef} className="h-[60vh] space-y-1.5 overflow-y-auto bg-slate-50 px-4 py-3">
        {!data ? (
          <div className="flex h-full items-center justify-center text-slate-500">
            <LoaderCircle className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
            {data.more && (
              <div className="text-center">
                <button type="button" onClick={older} className="my-1 rounded-xl bg-white px-3 py-1.5 text-xs font-extrabold text-violet-700 shadow-sm">
                  {t("رسايل أقدم", "Older messages")}
                </button>
              </div>
            )}
            {data.items.map((m) => {
              const day = dateOf(m.ts, isAr);
              const sep = day !== lastDay;
              lastDay = day;
              const mine = !!m.from_me;
              let content: ReactNode;
              if (m.t === 7) content = <span className="text-xs font-extrabold text-amber-700">{t("📣 العميل جه من إعلان", "📣 Came from an ad")}</span>;
              else if (m.t === 15) content = <i className="text-slate-400">{t("🚫 الرسالة دي اتمسحت", "🚫 This message was deleted")}</i>;
              else if (m.t && m.t !== 0) {
                const lbl = TYPES[m.t] ? TYPES[m.t][isAr ? 0 : 1] : t("رسالة", "Message");
                const dur = m.dur ? ` · ${Math.floor(m.dur / 60)}:${String(m.dur % 60).padStart(2, "0")}` : "";
                content = (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {m.has_thumb ? (
                      <img
                        src={`${BASE}/thumb?${bq}&id=${m.id}`}
                        alt=""
                        className="mb-1 max-h-48 rounded-lg"
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : null}
                    <span className="text-xs font-extrabold text-slate-500">
                      {lbl}
                      {dur}
                    </span>
                    {(m.cap || m.txt) && <div className="mt-0.5 whitespace-pre-wrap">{m.cap || m.txt}</div>}
                  </>
                );
              } else content = <div className="whitespace-pre-wrap">{m.txt}</div>;
              return (
                <div key={m.id}>
                  {sep && (
                    <div className="my-2 text-center">
                      <span className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-extrabold text-slate-500 shadow-sm">{day}</span>
                    </div>
                  )}
                  <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[82%] rounded-2xl px-3 py-1.5 text-[13px] leading-6 text-slate-800 shadow-sm ${mine ? "bg-violet-100" : "bg-white"}`}>
                      {content}
                      <div className="mt-0.5 text-end text-[10px] font-bold text-slate-400">{timeOf(m.ts, isAr)}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </div>
    </Dialog>
  );
}
