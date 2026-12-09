"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BadgeCheck,
  BarChart3,
  Clock,
  Download,
  Flame,
  LifeBuoy,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Share2,
  Timer,
  TrendingUp,
  Users,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { AiPerformancePanel } from "@/components/ai-performance-panel";

/*
 * Theming: only the plain neutral (white/slate) and violet classes are used for
 * chrome and accents. Inside `.mc-redesign` (globals.css) they become the warm
 * cream/amber (light) or ink/amber (dark) palette. That block remaps STATIC
 * classes only — hover:/focus: variants keep their stock colours — so hover and
 * focus here switch on a ring whose colour comes from the static, remapped
 * `ring-violet-300`, never a hover background or text colour. Semantic colours
 * (emerald/amber/rose/sky/orange) appear only as tints, dots, icons and large
 * numbers, so small text stays readable on both palettes.
 */

/* ------------------------------- types ---------------------------------- */
type AgentRow = {
  username: string;
  name: string;
  conversations: number;
  responseRate: number;
  avgResponseMinutes: number | null;
  hot: number;
  sale: number;
  cold: number;
};
type PlatformCounts = { facebook: number; instagram: number; snapchat?: number; whatsapp_campaign?: number; other: number };
type DayCount = { day: string; count: number };
type Analytics = {
  ok: boolean;
  /** The from/to this answer was fetched for; the daily chart is drawn over it. */
  range: { from: string; to: string };
  slaMinutes: number;
  totals: { conversations: number; responseRate: number; avgResponseMinutes: number | null; responded: number };
  platform: PlatformCounts;
  platformSales?: PlatformCounts;
  leadStatus: { hot: number; sale: number; cold: number };
  perDay: DayCount[];
  agents: AgentRow[];
  agentOptions: { username: string; name: string }[];
};
type SupportHit = { phone: string; name: string; owner: string; snippet: string; at: string };
type SupportData = { messageCount: number; customerCount: number; capped: boolean; sample: SupportHit[] };
type IconType = ComponentType<{ className?: string }>;
type Translate = (ar: string, en: string) => string;
type Tone = "good" | "warn" | "bad";
type SortKey = "conversations" | "responseRate" | "avg" | "hot" | "sale" | "cold" | "conversion";
type SortState = { key: SortKey; dir: "asc" | "desc" };

/* ----------------------------- constants -------------------------------- */
const REFRESH_MS = 15000;
/** A request still open after this long is given up, so a hung one cannot stall the live refresh. */
const LOAD_TIMEOUT_MS = 60000;
const SEARCH_DEBOUNCE_MS = 500;
/** The analytics route's SLA_MINUTES; only used when an `empty` answer carries none. */
const SLA_FALLBACK = 15;
/** Earliest day the date filters take (see isDay). */
const MIN_DAY = "2000-01-01";
const QUICK_RANGES = [
  { days: 0, ar: "اليوم", en: "Today" },
  { days: 6, ar: "7 أيام", en: "7 days" },
  { days: 29, ar: "30 يوم", en: "30 days" },
] as const;
const BRANDS = [
  { value: "birdie", label: "Birdie" },
  { value: "melsya", label: "Melysa" },
  { value: "mismon", label: "Mismon" },
  { value: "iboria", label: "Iboria" },
] as const;
const SUPPORT_KEYWORDS = ["دعم", "الدعم الفني", "مشكلة", "صيانة", "عطل", "ضمان"];
const LEAD_COLORS = { sale: "#10b981", hot: "#f97316", cold: "#94a3b8" } as const;
const ZERO_PLATFORM = { facebook: 0, instagram: 0, snapchat: 0, whatsapp_campaign: 0, other: 0 };

const TONE_TEXT: Record<Tone, string> = { good: "text-emerald-600", warn: "text-amber-600", bad: "text-rose-600" };
const TONE_CHIP: Record<Tone, string> = {
  good: "bg-emerald-500/15 text-emerald-600",
  warn: "bg-amber-500/15 text-amber-600",
  bad: "bg-rose-500/15 text-rose-600",
};
const TONE_TINT: Record<Tone, string> = { good: "bg-emerald-500/15", warn: "bg-amber-500/15", bad: "bg-rose-500/15" };
const TONE_DOT: Record<Tone, string> = { good: "bg-emerald-500", warn: "bg-amber-500", bad: "bg-rose-500" };
const ACCENT_CHIP = "bg-violet-100 text-violet-700";
const NEUTRAL_CHIP = "bg-slate-100 text-slate-500";
const INFO_CHIP = "bg-sky-500/15 text-sky-600";
const HOT_CHIP = "bg-orange-500/15 text-orange-600";
const FOCUS_RING = "ring-violet-300 focus-visible:outline-none focus-visible:ring-2";
const HOVER_RING = "hover:ring-1";
/** Date inputs and selects; the arbitrary variant gives the native picker its dark UI on the dark palette. */
const INPUT_BASE =
  "h-9 rounded-xl border bg-slate-50 px-3 text-sm font-bold text-slate-700 outline-none ring-violet-300 transition focus:ring-2 [[data-mc-theme=dark]_&]:[color-scheme:dark]";
const INPUT_CLS = `${INPUT_BASE} border-slate-200`;
/** A date that breaks the range rule. The rose border replaces the neutral one, whose !important remap would win over it. */
const INPUT_BAD = `${INPUT_BASE} border-rose-500`;

/* ------------------------------ helpers --------------------------------- */
function isoDaysAgo(base: string, days: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Today as YYYY-MM-DD in UTC, the day boundary the analytics route uses. */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * A complete YYYY-MM-DD calendar day from MIN_DAY on. Anything else is a date still being typed:
 * a native date input reports "" while a field is blank or half-filled, and a year typed digit by
 * digit passes through 0002, 0020 and 0202 on its way to 2026.
 */
function isDay(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < MIN_DAY) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Which typed date breaks from ≤ to ≤ today (both, when only their order is wrong). */
function rangeFaults(from: string, to: string, today: string): { from: boolean; to: boolean } {
  const fromOk = isDay(from);
  const toOk = isDay(to) && to <= today;
  const ordered = !fromOk || !isDay(to) || from <= to;
  return { from: !fromOk || !ordered, to: !toOk || !ordered };
}

/** A range the page can fetch: two complete days with from ≤ to ≤ today. */
function isUsableRange(from: string, to: string, today: string): boolean {
  const f = rangeFaults(from, to, today);
  return !f.from && !f.to;
}

/** Fill every day in [from,to] (0 for empty days) so the chart shows a real trend. */
function fillDailyRange(from: string, to: string, series: { day: string; count: number }[]): { day: string; count: number }[] {
  const map = new Map(series.map((d) => [d.day, d.count]));
  const out: { day: string; count: number }[] = [];
  const end = new Date(`${to}T00:00:00Z`);
  const d = new Date(`${from}T00:00:00Z`);
  for (let guard = 0; d <= end && guard < 120; guard++) {
    const day = d.toISOString().slice(0, 10);
    out.push({ day, count: map.get(day) || 0 });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

/** Whole number, Latin digits, thousands separators. */
function fmtInt(n: number | null | undefined): string {
  return (Number(n) || 0).toLocaleString("en-US");
}

/** At most one decimal: 3, 3.5. */
function fmtNum1(n: number): string {
  return (Number.isFinite(n) ? n : 0).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

/** A percentage with exactly one decimal: 12.5%. */
function fmtPct1(n: number): string {
  return `${(Number.isFinite(n) ? n : 0).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** part / whole as a percentage, 0 when whole is 0. */
function shareOf(part: number, whole: number): number {
  return whole > 0 ? (part / whole) * 100 : 0;
}

function toneFor(rate: number): Tone {
  return rate >= 80 ? "good" : rate >= 50 ? "warn" : "bad";
}

function needsFollowUp(a: AgentRow, slaMinutes: number): boolean {
  return a.conversations > 0 && (a.responseRate < 50 || (a.avgResponseMinutes != null && a.avgResponseMinutes > slaMinutes));
}

/** Inclusive number of days in [from,to]; 0 when either is not a date or to < from. */
function daysInRange(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return 0;
  return Math.round((b - a) / 86400000) + 1;
}

function daysLabel(n: number, isAr: boolean): string {
  if (!isAr) return n === 1 ? "1 day" : `${fmtInt(n)} days`;
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  if (n >= 3 && n <= 10) return `${n} أيام`;
  return `${fmtInt(n)} يوم`;
}

/** A YYYY-MM-DD (UTC) day as "19 Nov 2026" / "19 نوفمبر 2026". */
function fmtDay(iso: string, locale: string, withYear: boolean): string {
  const opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", timeZone: "UTC" };
  if (withYear) opts.year = "numeric";
  try {
    return new Intl.DateTimeFormat(locale, opts).format(new Date(`${iso}T00:00:00Z`));
  } catch {
    return iso;
  }
}

/** A message time as "19 Nov, 14:05". */
function fmtStamp(at: string, locale: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch {
    return at.slice(0, 16).replace("T", " ");
  }
}

/** Print every `step`-th day label under the bars, counted back from the last day. */
function labelStep(days: number): number {
  return days > 45 ? 3 : Math.max(1, Math.ceil(days / 15));
}

/**
 * When the pool or the brand has nothing to count, the analytics route answers
 * `{ ok, empty: true, agents }` with no totals, platform or perDay — and in that
 * answer `agents` is the agent-filter list, not stats. Fill the gaps with zeros
 * so the page shows an honest empty state instead of failing to render.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalizeAnalytics(j: any, range: { from: string; to: string }): Analytics {
  const empty = Boolean(j?.empty);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rawAgents: any[] = Array.isArray(j?.agents) ? j.agents : [];
  const agentOptions: { username: string; name: string }[] = Array.isArray(j?.agentOptions)
    ? j.agentOptions
    : empty
      ? rawAgents
          .map((a) => ({ username: String(a?.username ?? ""), name: String(a?.name ?? a?.username ?? "") }))
          .filter((a) => a.username)
      : [];
  return {
    ok: true,
    range,
    slaMinutes: Number(j?.slaMinutes) || SLA_FALLBACK,
    totals: { conversations: 0, responseRate: 0, avgResponseMinutes: null, responded: 0, ...(j?.totals || {}) },
    platform: { ...ZERO_PLATFORM, ...(j?.platform || {}) },
    platformSales: { ...ZERO_PLATFORM, ...(j?.platformSales || {}) },
    leadStatus: { hot: 0, sale: 0, cold: 0, ...(j?.leadStatus || {}) },
    perDay: Array.isArray(j?.perDay) ? j.perDay : [],
    agents: empty ? [] : (rawAgents as AgentRow[]),
    agentOptions,
  };
}

const SORT_VALUE: Record<SortKey, (a: AgentRow) => number | null> = {
  conversations: (a) => a.conversations,
  responseRate: (a) => a.responseRate,
  avg: (a) => a.avgResponseMinutes,
  hot: (a) => a.hot,
  sale: (a) => a.sale,
  cold: (a) => a.cold,
  conversion: (a) => (a.conversations > 0 ? a.sale / a.conversations : null),
};

/** Sorted copy; empty values (no reply time yet) always go last, ties by conversations then name. */
function sortAgents(rows: AgentRow[], { key, dir }: SortState): AgentRow[] {
  const value = SORT_VALUE[key];
  return [...rows].sort((x, y) => {
    const a = value(x);
    const b = value(y);
    if (a !== b) {
      if (a == null) return 1;
      if (b == null) return -1;
      return dir === "asc" ? a - b : b - a;
    }
    return y.conversations - x.conversations || String(x.name).localeCompare(String(y.name));
  });
}

/* --------------------------- small components ---------------------------- */
function CardTitle({ icon: Icon, title, aside, className = "" }: { icon: IconType; title: string; aside?: ReactNode; className?: string }) {
  return (
    <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <h3 className="flex items-center gap-2 text-sm font-black text-slate-800">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
          <Icon className="h-4 w-4" />
        </span>
        {title}
      </h3>
      {aside}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] font-bold text-slate-400">{label}</span>
      {children}
    </label>
  );
}

function KpiTile({
  icon: Icon,
  label,
  value,
  unit,
  sub,
  chip,
  valueClass = "text-slate-900",
  alert = false,
}: {
  icon: IconType;
  label: string;
  value: string;
  unit?: string;
  sub: string;
  chip: string;
  valueClass?: string;
  alert?: boolean;
}) {
  return (
    <div className={`flex min-w-0 flex-col rounded-2xl border bg-white p-4 shadow-sm ${alert ? "border-amber-400" : "border-slate-200"}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold leading-5 text-slate-500">{label}</p>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${chip}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className={`mt-auto whitespace-nowrap pt-3 text-3xl font-black leading-none tabular-nums ${valueClass}`}>
        {value}
        {unit && <span className="ms-1 text-sm font-bold text-slate-400">{unit}</span>}
      </p>
      <p className="mt-1.5 truncate text-[11px] font-bold text-slate-400" title={sub}>
        {sub}
      </p>
    </div>
  );
}

function RatePill({ rate }: { rate: number }) {
  const tone = toneFor(rate);
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-black tabular-nums text-slate-800 ${TONE_TINT[tone]}`}>
      <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${TONE_DOT[tone]}`} />
      {rate}%
    </span>
  );
}

function SortHeader({ k, label, sort, onSort, dot }: { k: SortKey; label: string; sort: SortState; onSort: (k: SortKey) => void; dot?: string }) {
  const active = sort.key === k;
  const Arrow = !active ? ArrowUpDown : sort.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"} className="px-2 py-2 text-center">
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 font-black transition ${FOCUS_RING} ${HOVER_RING} ${active ? "text-violet-700" : ""}`}
      >
        {dot && <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} />}
        {label}
        <Arrow aria-hidden className={`h-3 w-3 shrink-0 ${active ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}

/** Full-width daily bars: count on top, dashed daily-average line, peak day in full accent. */
function DailyBars({ data, t }: { data: DayCount[]; t: Translate }) {
  const n = data.length;
  if (!n) {
    return <p className="py-10 text-center text-sm font-bold text-slate-400">{t("لا توجد بيانات في الفترة المختارة", "No data for the selected period")}</p>;
  }
  let total = 0;
  let max = 0;
  let peakIdx = -1;
  data.forEach((d, i) => {
    total += d.count;
    if (d.count > 0 && d.count >= max) {
      max = d.count;
      peakIdx = i; // the most recent peak day
    }
  });
  const avg = total / n;
  const scale = Math.max(1, max);
  const step = labelStep(n);
  const colMin = n > 45 ? 22 : 10; // past ~45 days the bars keep a readable width and the chart scrolls
  const gap = 4;
  const pad = 10; // room for the first/last label to overhang its bar
  const countSize = n > 20 ? "text-[9px]" : "text-[10px]";
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] font-bold text-slate-500">
        <span>
          {t("الإجمالي", "Total")} <b className="font-black tabular-nums text-slate-800">{fmtInt(total)}</b>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="w-5 border-t-2 border-dashed border-current" />
          {t("المتوسط اليومي", "Daily average")} <b className="font-black tabular-nums text-slate-800">{fmtNum1(avg)}</b>
        </span>
        {peakIdx >= 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-violet-600" />
            {t("أعلى يوم", "Peak day")} <b className="font-black tabular-nums text-slate-800">{fmtInt(max)}</b>
            <span dir="ltr" className="tabular-nums">
              {data[peakIdx].day.slice(5)}
            </span>
          </span>
        )}
      </div>
      <div className="overflow-x-auto pb-1">
        <div className="w-full" style={{ minWidth: n * colMin + (n - 1) * gap + pad * 2, paddingInline: pad }}>
          <div className="relative h-48 border-b border-slate-200">
            <div className="absolute inset-x-0 bottom-0 top-6 flex items-end" style={{ gap }}>
              {total > 0 && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-dashed border-current text-slate-500"
                  style={{ bottom: `${(avg / scale) * 100}%` }}
                />
              )}
              {data.map((d) => {
                const isPeak = max > 0 && d.count === max;
                return (
                  <div key={d.day} title={`${d.day}: ${fmtInt(d.count)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
                    <span
                      className={`mb-1 shrink-0 font-black leading-none tabular-nums ${countSize} ${
                        isPeak ? "text-violet-700" : d.count ? "text-slate-500" : "text-slate-300"
                      }`}
                    >
                      {fmtInt(d.count)}
                    </span>
                    <div
                      className={`w-full max-w-[44px] shrink-0 rounded-t-md ${d.count ? (isPeak ? "bg-violet-600" : "bg-violet-500 opacity-60") : "bg-slate-200"}`}
                      style={{ height: d.count ? `${(d.count / scale) * 100}%` : 2 }}
                    />
                  </div>
                );
              })}
            </div>
            {total === 0 && (
              <p className="absolute inset-0 flex items-center justify-center text-sm font-bold text-slate-400">
                {t("لا توجد محادثات في الفترة المختارة", "No conversations in the selected period")}
              </p>
            )}
          </div>
          <div className="mt-1.5 flex" style={{ gap }}>
            {data.map((d, i) => {
              const back = n - 1 - i;
              const show = back % step === 0;
              const minor = Math.floor(back / step) % 2 === 1; // only from sm up, so phones get half the labels
              return (
                <div key={d.day} className="relative h-4 min-w-0 flex-1">
                  {show && (
                    <span
                      dir="ltr"
                      className={`absolute left-1/2 top-0 -translate-x-1/2 whitespace-nowrap text-[10px] font-bold tabular-nums text-slate-400 ${minor ? "hidden sm:block" : ""}`}
                    >
                      {d.day.slice(5)}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ component -------------------------------- */
export function CampaignDashboardRedesign({ inheritTheme = false }: { inheritTheme?: boolean } = {}) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t: Translate = (ar, en) => (isAr ? ar : en);
  const locale = isAr ? "ar-EG-u-nu-latn" : "en-GB";
  const mins = (n: number | null) => (n != null ? `${fmtNum1(n)} ${isAr ? "د" : "m"}` : "—");

  // Read on every render (cheap), so a page left open past midnight still offers the right "Today".
  const today = todayIso();
  // `from`/`to` is the range the page fetches, exports and describes, and it only ever holds a
  // usable one. The date inputs show `fromInput`/`toInput`, exactly what is typed, so a date typed
  // digit by digit is never clamped or rewritten mid-entry (see setDates).
  const [from, setFrom] = useState(() => isoDaysAgo(todayIso(), 6));
  const [to, setTo] = useState(today);
  const [fromInput, setFromInput] = useState(from);
  const [toInput, setToInput] = useState(to);
  const [datesFocused, setDatesFocused] = useState(false);
  const rangeHintId = useId();
  const [brand, setBrand] = useState("all");
  const [agent, setAgent] = useState("all");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true); // the first load starts on mount
  const [loadFailed, setLoadFailed] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [sort, setSort] = useState<SortState>({ key: "conversations", dir: "desc" });

  // Support-request keyword search over the pool's inbound messages.
  const [kw, setKw] = useState("دعم");
  const [supData, setSupData] = useState<SupportData | null>(null);
  const [supLoading, setSupLoading] = useState(false);
  const [supFailed, setSupFailed] = useState(false);

  // Only the newest request may write state (a slow answer for old filters must not
  // overwrite a newer one), and a background refresh is skipped while one is in flight.
  const loadSeq = useRef(0);
  const loadBusy = useRef(false);
  const supSeq = useRef(0);

  // `silent` = a background auto-refresh: update the numbers in place WITHOUT the
  // loading state, so the dashboard stays live (a new lead / an agent's reply shows
  // up on its own) but never flickers.
  const load = useCallback(
    async (silent = false) => {
      if (silent && loadBusy.current) return;
      const id = ++loadSeq.current;
      loadBusy.current = true;
      if (!silent) {
        setLoading(true);
        setLoadFailed(false);
      }
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), LOAD_TIMEOUT_MS);
      try {
        const q = new URLSearchParams({ from, to, brand, agent });
        const res = await fetch(`/api/campaign/analytics?${q.toString()}`, { signal: ctrl.signal });
        const j = await res.json();
        if (id !== loadSeq.current) return;
        if (!j.ok) throw new Error(j.error || "failed");
        setData(normalizeAnalytics(j, { from, to }));
        setLoadFailed(false);
        setUpdatedAt(new Date());
      } catch {
        if (id === loadSeq.current && !silent) {
          setLoadFailed(true);
          setData(null);
        }
      } finally {
        clearTimeout(timer);
        if (id === loadSeq.current) {
          loadBusy.current = false;
          if (!silent) setLoading(false);
        }
      }
    },
    [from, to, brand, agent],
  );

  // Full load on mount / filter change.
  useEffect(() => {
    void load();
  }, [load]);

  // Live auto-refresh every 15s (silent). The component only mounts while its tab is
  // on screen, so polling stops when the viewer switches back to the inbox.
  useEffect(() => {
    const id = setInterval(() => void load(true), REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const searchSupport = useCallback(
    async (term: string) => {
      const q = term.trim();
      const id = ++supSeq.current;
      if (q.length < 2) {
        setSupData(null);
        setSupFailed(false);
        setSupLoading(false);
        return;
      }
      setSupLoading(true);
      setSupFailed(false);
      try {
        const sp = new URLSearchParams({ from, to, brand, agent, q });
        const res = await fetch(`/api/campaign/support-search?${sp.toString()}`);
        const j = await res.json();
        if (id !== supSeq.current) return;
        if (!j.ok) throw new Error(j.error || "failed");
        setSupData({
          messageCount: Number(j.messageCount) || 0,
          customerCount: Number(j.customerCount) || 0,
          capped: Boolean(j.capped),
          sample: Array.isArray(j.sample) ? j.sample : [],
        });
      } catch {
        if (id !== supSeq.current) return;
        setSupFailed(true);
        setSupData(null);
      } finally {
        if (id === supSeq.current) setSupLoading(false);
      }
    },
    [from, to, brand, agent],
  );

  // Re-run the support search when filters or the keyword change (debounced).
  useEffect(() => {
    const id = setTimeout(() => void searchSupport(kw), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [searchSupport, kw]);

  const exportUrl = `/api/campaign/leads/export?${new URLSearchParams({ from, to, brand, agent, lang: language }).toString()}`;
  const agentOptions = data?.agentOptions || [];
  // An agent picked earlier who is not on the current brand's list still shows as selected.
  const agentMissing = agent !== "all" && !agentOptions.some((a) => a.username === agent);
  // The inputs hold whatever is typed, and the fetched range moves only once the pair is usable.
  // A native date input emits intermediate values while a field is typed (0002-11-19 on the way
  // to 2026, 2026-11-01 on the way to the 16th), so those neither snap the field nor fire a
  // request; until the pair is valid the page keeps showing, and exporting, the last good range.
  const setDates = (nextFrom: string, nextTo: string) => {
    setFromInput(nextFrom);
    setToInput(nextTo);
    if (isUsableRange(nextFrom, nextTo, todayIso())) {
      setFrom(nextFrom);
      setTo(nextTo);
    }
  };
  const quick = (days: number) => {
    const now = todayIso();
    setDates(isoDaysAgo(now, days), now);
  };
  const activeQuick = toInput === today ? (QUICK_RANGES.find((r) => fromInput === isoDaysAgo(today, r.days))?.days ?? null) : null;
  // A field left empty or half-typed gets the date of the range on screen back.
  const restoreFrom = () => {
    if (!isDay(fromInput)) setDates(from, toInput);
  };
  const restoreTo = () => {
    if (!isDay(toInput)) setDates(fromInput, to);
  };
  // Judged once focus has left both date inputs, so typing a date never flashes an error.
  const faults = rangeFaults(fromInput, toInput, today);
  const showRangeError = !datesFocused && (faults.from || faults.to);
  const fromBad = showRangeError && faults.from;
  const toBad = showRangeError && faults.to;

  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const period = from === to ? fmtDay(to, locale, true) : `${fmtDay(from, locale, !sameYear)} – ${fmtDay(to, locale, true)}`;
  const brandLabel = BRANDS.find((b) => b.value === brand)?.label || "";
  const agentLabel = agent === "all" ? "" : agentOptions.find((a) => a.username === agent)?.name || agent;
  const caption = [period, daysLabel(daysInRange(from, to), isAr), brandLabel, agentLabel].filter(Boolean).join(" · ");

  const sla = data?.slaMinutes ?? SLA_FALLBACK;
  const conv = data?.totals.conversations ?? 0;
  const responded = data?.totals.responded ?? 0;
  const rate = data?.totals.responseRate ?? 0;
  const avgReply = data?.totals.avgResponseMinutes ?? null;
  const notReplied = Math.max(0, conv - responded);
  const rateTone: Tone | null = conv > 0 ? toneFor(rate) : null;
  const lead = data?.leadStatus ?? { hot: 0, sale: 0, cold: 0 };
  const leadTotal = lead.hot + lead.sale + lead.cold;
  const leadSegs = [
    { key: "sale", label: t("مبيعات", "Sales"), value: lead.sale, color: LEAD_COLORS.sale },
    { key: "hot", label: t("مهم (Hot)", "Hot"), value: lead.hot, color: LEAD_COLORS.hot },
    { key: "cold", label: t("عادي", "Regular"), value: lead.cold, color: LEAD_COLORS.cold },
  ];
  const sourceDefs: { key: keyof PlatformCounts; label: string; color: string }[] = [
    { key: "facebook", label: "Facebook", color: "#1877f2" },
    { key: "instagram", label: "Instagram", color: "#e1306c" },
    { key: "snapchat", label: "Snapchat", color: "#f5c400" },
    { key: "whatsapp_campaign", label: t("كامبين واتساب", "WhatsApp campaign"), color: "#25d366" },
    { key: "other", label: t("ديركت / أخرى", "Direct / Other"), color: "#94a3b8" },
  ];
  const sources = data
    ? sourceDefs.map((s) => ({ ...s, conv: Number(data.platform[s.key]) || 0, sales: Number(data.platformSales?.[s.key]) || 0 }))
    : [];
  const srcConv = sources.reduce((sum, s) => sum + s.conv, 0);
  const srcSales = sources.reduce((sum, s) => sum + s.sales, 0);
  const daily = data ? fillDailyRange(data.range.from, data.range.to, data.perDay) : [];
  const sortedAgents = useMemo(() => (data ? sortAgents(data.agents, sort) : []), [data, sort]);
  const maxAgentConv = sortedAgents.reduce((m, a) => Math.max(m, a.conversations), 0);
  const followUps = sortedAgents.filter((a) => needsFollowUp(a, sla)).length;
  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));

  const content = (
    // The page takes the redesign's canvas colour, so the white cards sit above it
    // in both themes (bg-slate-50 maps to surface-2, which is darker than the
    // cards in the dark palette and made them look sunken).
    <div className="h-full overflow-y-auto p-4 lg:p-6" style={{ background: "var(--mc-canvas)" }} dir={isAr ? "rtl" : "ltr"}>
      <div className="space-y-4">
        {/* 1. Header */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-lg font-black leading-tight text-slate-900 lg:text-xl">{t("داشبورد ميجا شات", "MegaChat dashboard")}</h2>
              <p className="mt-0.5 truncate text-xs font-bold text-slate-500" title={caption}>
                {caption}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {updatedAt && (
              <span className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-500">
                {loading ? (
                  <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span aria-hidden className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                  </span>
                )}
                <span>
                  {t("مباشر", "Live")} •{" "}
                  <span className="tabular-nums">
                    {updatedAt.toLocaleTimeString(isAr ? "ar-EG-u-nu-latn" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </span>
                </span>
              </span>
            )}
            <a
              href={exportUrl}
              className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-xl bg-violet-600 px-4 text-sm font-bold text-white shadow-sm transition hover:opacity-90 ${FOCUS_RING}`}
            >
              <Download className="h-4 w-4" />
              {t("تصدير Excel", "Export Excel")}
            </a>
          </div>
        </header>

        {/* 2. Filters */}
        <section
          aria-label={t("الفلاتر", "Filters")}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:p-4"
        >
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-bold text-slate-400">{t("الفترة", "Period")}</span>
            <div role="group" aria-label={t("فترات سريعة", "Quick ranges")} className="flex h-9 items-center gap-1 rounded-xl bg-slate-100 p-1">
              {QUICK_RANGES.map((r) => {
                const on = activeQuick === r.days;
                return (
                  <button
                    key={r.days}
                    type="button"
                    aria-pressed={on}
                    onClick={() => quick(r.days)}
                    className={`h-full whitespace-nowrap rounded-lg px-3 text-xs font-bold transition ${FOCUS_RING} ${
                      on ? "bg-violet-600 text-white shadow-sm" : `text-slate-600 ${HOVER_RING}`
                    }`}
                  >
                    {t(r.ar, r.en)}
                  </button>
                );
              })}
            </div>
          </div>
          {/* `contents` leaves both fields in the filter row; the wrapper only notes whether either date has focus. */}
          <div
            className="contents"
            onFocus={() => setDatesFocused(true)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setDatesFocused(false);
            }}
          >
            <Field label={t("من", "From")}>
              <input
                type="date"
                value={fromInput}
                min={MIN_DAY}
                max={isDay(toInput) && toInput <= today ? toInput : today}
                onChange={(e) => setDates(e.target.value, toInput)}
                onBlur={restoreFrom}
                aria-invalid={fromBad || undefined}
                aria-describedby={showRangeError ? rangeHintId : undefined}
                className={fromBad ? INPUT_BAD : INPUT_CLS}
              />
            </Field>
            <Field label={t("إلى", "To")}>
              <input
                type="date"
                value={toInput}
                min={isDay(fromInput) ? fromInput : MIN_DAY}
                max={today}
                onChange={(e) => setDates(fromInput, e.target.value)}
                onBlur={restoreTo}
                aria-invalid={toBad || undefined}
                aria-describedby={showRangeError ? rangeHintId : undefined}
                className={toBad ? INPUT_BAD : INPUT_CLS}
              />
            </Field>
          </div>
          <Field label={t("البراند", "Brand")}>
            <select value={brand} onChange={(e) => setBrand(e.target.value)} className={INPUT_CLS}>
              <option value="all">{t("كل البراندات", "All brands")}</option>
              {BRANDS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("الموظف", "Agent")}>
            <select value={agent} onChange={(e) => setAgent(e.target.value)} className={`${INPUT_CLS} max-w-[240px]`}>
              <option value="all">{t("كل الموظفين", "All agents")}</option>
              {agentMissing && <option value={agent}>{agent}</option>}
              {agentOptions.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.name}
                </option>
              ))}
            </select>
          </Field>
          {showRangeError && (
            <p id={rangeHintId} role="alert" className="flex basis-full items-start gap-1.5 text-[11px] font-bold leading-5 text-slate-600">
              <AlertTriangle aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
              <span>
                {t(
                  `الفترة دي مش صحيحة، والأرقام لسه لفترة ${period}. تاريخ «من» لازم يكون قبل «إلى» أو نفس اليوم، و«إلى» مايكونش بعد النهارده.`,
                  `That range isn't valid, so the numbers still show ${period}. From must be on or before To, and To can't be after today.`,
                )}
              </span>
            </p>
          )}
        </section>

        {loadFailed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
            <AlertTriangle aria-hidden className="h-5 w-5 shrink-0 text-rose-600" />
            <p className="flex-1 text-sm font-bold text-slate-800">{t("فشل تحميل البيانات", "Failed to load data")}</p>
            <button
              type="button"
              onClick={() => void load()}
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition ${FOCUS_RING} ${HOVER_RING}`}
            >
              <RefreshCw aria-hidden className="h-3.5 w-3.5" />
              {t("إعادة المحاولة", "Retry")}
            </button>
          </div>
        )}

        {loading && !data && (
          <div className="space-y-4" aria-busy="true">
            <p className="flex items-center gap-2 text-sm font-bold text-slate-400">
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              {t("جاري التحميل...", "Loading...")}
            </p>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="h-[120px] animate-pulse rounded-2xl border border-slate-200 bg-white" />
              ))}
            </div>
            <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
        )}

        {data && (
          <div className={`space-y-4 transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            {/* 3. KPI tiles */}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <KpiTile
                icon={MessageCircle}
                label={t("المحادثات", "Conversations")}
                value={fmtInt(conv)}
                sub={t("عملاء تواصلوا في الفترة", "customers who wrote in")}
                chip={ACCENT_CHIP}
              />
              <KpiTile
                icon={TrendingUp}
                label={t(`تم الرد خلال ${sla} دقيقة`, `Replied within ${sla} min`)}
                value={`${rate}%`}
                sub={t(`${fmtInt(responded)} من ${fmtInt(conv)}`, `${fmtInt(responded)} of ${fmtInt(conv)}`)}
                chip={rateTone ? TONE_CHIP[rateTone] : NEUTRAL_CHIP}
                valueClass={rateTone ? TONE_TEXT[rateTone] : undefined}
              />
              <KpiTile
                icon={Timer}
                label={t("متوسط زمن الرد", "Average reply time")}
                value={avgReply != null ? fmtNum1(avgReply) : "—"}
                unit={avgReply != null ? t("دقيقة", "min") : undefined}
                sub={t(`للردود خلال ${sla} دقيقة`, `for replies within ${sla} min`)}
                chip={INFO_CHIP}
              />
              <KpiTile
                icon={Clock}
                label={t(`بدون رد خلال ${sla} دقيقة`, `Not replied within ${sla} min`)}
                value={fmtInt(notReplied)}
                sub={t("تحتاج متابعة", "need follow-up")}
                chip={notReplied > 0 ? TONE_CHIP.warn : NEUTRAL_CHIP}
                valueClass={notReplied > 0 ? TONE_TEXT.warn : undefined}
                alert={notReplied > 0}
              />
              <KpiTile
                icon={Flame}
                label={t("عملاء مهمّون (Hot)", "Hot leads")}
                value={fmtInt(lead.hot)}
                sub={t(`${fmtPct1(shareOf(lead.hot, conv))} من المحادثات`, `${fmtPct1(shareOf(lead.hot, conv))} of conversations`)}
                chip={HOT_CHIP}
              />
              <KpiTile
                icon={BadgeCheck}
                label={t("مبيعات", "Sales")}
                value={fmtInt(lead.sale)}
                sub={t(`نسبة التحويل ${fmtPct1(shareOf(lead.sale, conv))}`, `conversion ${fmtPct1(shareOf(lead.sale, conv))}`)}
                chip={TONE_CHIP.good}
              />
            </div>

            {/* 4. Conversations per day */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:p-5">
              <CardTitle icon={BarChart3} title={t("المحادثات باليوم", "Conversations per day")} />
              <DailyBars data={daily} t={t} />
            </section>

            {/* 5. Sources + lead status */}
            <div className="grid gap-4 lg:grid-cols-5">
              <section className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white shadow-sm lg:col-span-3">
                <CardTitle className="px-4 pt-4" icon={Share2} title={t("المصادر: المحادثات والمبيعات", "Sources: conversations & sales")} />
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead>
                      <tr className="border-y border-slate-100 bg-slate-50 text-[11px] font-black text-slate-500">
                        <th scope="col" className="px-4 py-2 text-start">{t("المصدر", "Source")}</th>
                        <th scope="col" className="px-3 py-2 text-center">{t("المحادثات", "Conversations")}</th>
                        <th scope="col" className="px-3 py-2 text-center">{t("مبيعات مؤكدة", "Confirmed sales")}</th>
                        <th scope="col" className="px-3 py-2 text-center">{t("التحويل", "Conversion")}</th>
                        <th scope="col" className="px-4 py-2 text-start">{t("الحصة من المحادثات", "Share of conversations")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sources.map((s) => {
                        const share = shareOf(s.conv, srcConv);
                        return (
                          <tr key={s.key} className="border-b border-slate-100">
                            <td className="px-4 py-2.5">
                              <span className="flex items-center gap-2 whitespace-nowrap font-bold text-slate-700">
                                <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                                {s.label}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-center font-black tabular-nums text-slate-800">{fmtInt(s.conv)}</td>
                            <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-700">{fmtInt(s.sales)}</td>
                            <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-600">
                              {s.conv > 0 ? fmtPct1(shareOf(s.sales, s.conv)) : "—"}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 min-w-[60px] flex-1 overflow-hidden rounded-full bg-slate-100">
                                  <div className="h-full rounded-full" style={{ width: `${share}%`, background: s.color }} />
                                </div>
                                <span className="w-12 shrink-0 text-end text-[11px] font-bold tabular-nums text-slate-500">{fmtPct1(share)}</span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 text-slate-800">
                        <th scope="row" className="px-4 py-2.5 text-start text-xs font-black">{t("الإجمالي", "Total")}</th>
                        <td className="px-3 py-2.5 text-center font-black tabular-nums">{fmtInt(srcConv)}</td>
                        <td className="px-3 py-2.5 text-center font-black tabular-nums">{fmtInt(srcSales)}</td>
                        <td className="px-3 py-2.5 text-center font-black tabular-nums">{srcConv > 0 ? fmtPct1(shareOf(srcSales, srcConv)) : "—"}</td>
                        <td className="px-4 py-2.5 text-end text-[11px] font-bold tabular-nums text-slate-500">{srcConv > 0 ? "100%" : "—"}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="mt-auto px-4 py-3 text-[11px] font-medium leading-5 text-slate-400">
                  {t(
                    "بيعة مؤكدة = اللي الموظف سجّلها كبيع في الشات، خلال الفترة المختارة. المجموع = إجمالي المبيعات فوق.",
                    "Confirmed sale = recorded as a sale by the agent in chat, within the selected range. Sums to total Sales above.",
                  )}
                </p>
              </section>

              <section className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
                <CardTitle
                  icon={Flame}
                  title={t("حالة الليدز", "Lead status")}
                  aside={
                    <span className="text-[11px] font-bold text-slate-400">
                      {fmtInt(leadTotal)} {t("محادثة", "conversations")}
                    </span>
                  }
                />
                {leadTotal === 0 ? (
                  <p className="flex flex-1 items-center justify-center py-10 text-center text-sm font-bold text-slate-400">
                    {t("لا توجد بيانات في الفترة المختارة", "No data for the selected period")}
                  </p>
                ) : (
                  <>
                    <div
                      role="img"
                      aria-label={leadSegs.map((s) => `${s.label}: ${fmtInt(s.value)}`).join(t("، ", ", "))}
                      className="flex h-5 w-full gap-0.5 overflow-hidden rounded-full bg-slate-100"
                    >
                      {leadSegs
                        .filter((s) => s.value > 0)
                        .map((s) => (
                          <div
                            key={s.key}
                            title={`${s.label}: ${fmtInt(s.value)} (${fmtPct1(shareOf(s.value, leadTotal))})`}
                            className="h-full min-w-[4px]"
                            style={{ flexGrow: s.value, flexBasis: 0, background: s.color }}
                          />
                        ))}
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      {leadSegs.map((s) => (
                        <div key={s.key} className="min-w-0 rounded-xl bg-slate-50 p-3">
                          <span className="flex items-center gap-1.5 truncate text-xs font-bold text-slate-500">
                            <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                            {s.label}
                          </span>
                          <p className="mt-1.5 text-2xl font-black leading-none tabular-nums text-slate-900">{fmtInt(s.value)}</p>
                          <p className="mt-1 text-[11px] font-bold tabular-nums text-slate-400">{fmtPct1(shareOf(s.value, leadTotal))}</p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <p className="mt-auto pt-4 text-[11px] font-medium leading-5 text-slate-400">
                  {t(
                    "كل محادثة بتتحسب مرة واحدة: البيع الأول، بعده المهم، والباقي عادي.",
                    "Each conversation counts once: a sale first, then hot, everything else regular.",
                  )}
                </p>
              </section>
            </div>

            {/* 6. Per-agent performance */}
            <section className="min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm">
              <CardTitle
                className="px-4 pt-4"
                icon={Users}
                title={t("الأداء لكل موظف", "Per-agent performance")}
                aside={
                  <span className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-400">
                    {fmtInt(sortedAgents.length)} {t("موظف", "agents")}
                    {followUps > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-slate-700">
                        <AlertTriangle aria-hidden className="h-3 w-3 text-amber-600" />
                        {fmtInt(followUps)} {t("محتاج متابعة", "need follow-up")}
                      </span>
                    )}
                  </span>
                }
              />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[840px] text-sm">
                  <thead>
                    <tr className="border-y border-slate-100 bg-slate-50 text-[11px] font-black text-slate-500">
                      <th scope="col" className="w-12 px-3 py-2 text-center">#</th>
                      <th scope="col" className="px-3 py-2 text-start">{t("الموظف", "Agent")}</th>
                      <SortHeader k="conversations" label={t("المحادثات", "Conversations")} sort={sort} onSort={onSort} />
                      <SortHeader k="responseRate" label={t("نسبة الرد", "Response rate")} sort={sort} onSort={onSort} />
                      <SortHeader k="avg" label={t("متوسط الرد", "Avg. reply")} sort={sort} onSort={onSort} />
                      <SortHeader k="hot" label={t("مهم", "Hot")} sort={sort} onSort={onSort} dot={LEAD_COLORS.hot} />
                      <SortHeader k="sale" label={t("مبيعات", "Sales")} sort={sort} onSort={onSort} dot={LEAD_COLORS.sale} />
                      <SortHeader k="cold" label={t("عادي", "Regular")} sort={sort} onSort={onSort} dot={LEAD_COLORS.cold} />
                      <SortHeader k="conversion" label={t("التحويل", "Conversion")} sort={sort} onSort={onSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedAgents.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-4 py-10 text-center text-sm font-bold text-slate-400">
                          {t("لا توجد بيانات", "No data")}
                        </td>
                      </tr>
                    )}
                    {sortedAgents.map((a, i) => (
                      <tr key={a.username} className="border-b border-slate-100 last:border-0">
                        <td className="px-3 py-2.5 text-center">
                          <span className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-full bg-slate-100 px-1.5 text-[11px] font-black tabular-nums text-slate-500">
                            {i + 1}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-bold text-slate-800">{a.name}</span>
                            {needsFollowUp(a, sla) && (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-black text-slate-700">
                                <AlertTriangle aria-hidden className="h-3 w-3 text-amber-600" />
                                {t("محتاج متابعة", "Needs follow-up")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="w-10 shrink-0 text-end font-black tabular-nums text-slate-800">{fmtInt(a.conversations)}</span>
                            <div className="h-1.5 min-w-[56px] flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-violet-500" style={{ width: `${shareOf(a.conversations, maxAgentConv)}%` }} />
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <RatePill rate={a.responseRate} />
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-center font-bold tabular-nums text-slate-600">{mins(a.avgResponseMinutes)}</td>
                        <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-700">{fmtInt(a.hot)}</td>
                        <td className="px-3 py-2.5 text-center font-black tabular-nums text-slate-800">{fmtInt(a.sale)}</td>
                        <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-500">{fmtInt(a.cold)}</td>
                        <td className="px-3 py-2.5 text-center font-bold tabular-nums text-slate-700">
                          {a.conversations > 0 ? fmtPct1(shareOf(a.sale, a.conversations)) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 7. Support-request keyword search */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:p-5">
              <CardTitle icon={LifeBuoy} title={t("رسائل طلب الدعم الفني", "Technical-support requests")} />
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={kw}
                    onChange={(e) => setKw(e.target.value)}
                    placeholder={t("ابحث بكلمة…", "search a keyword…")}
                    aria-label={t("كلمة البحث", "Search keyword")}
                    dir="auto"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pe-3 ps-9 text-sm font-semibold text-slate-700 outline-none ring-violet-300 transition focus:ring-2"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUPPORT_KEYWORDS.map((k) => {
                    const on = kw === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setKw(k)}
                        className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${FOCUS_RING} ${
                          on ? "bg-violet-600 text-white" : `border border-slate-200 bg-white text-slate-600 ${HOVER_RING}`
                        }`}
                      >
                        {k}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="mt-4">
                {supLoading ? (
                  <p className="flex items-center gap-2 text-sm font-semibold text-slate-400">
                    <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                    {t("بيدوّر…", "searching…")}
                  </p>
                ) : supFailed ? (
                  <p className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <AlertTriangle aria-hidden className="h-4 w-4 text-rose-600" />
                    {t("فشل البحث", "Search failed")}
                  </p>
                ) : supData ? (
                  <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
                    <div className="grid grid-cols-2 content-start gap-2 lg:grid-cols-1">
                      <div className="rounded-xl bg-violet-50 p-3 text-center">
                        <p className="text-3xl font-black tabular-nums text-violet-700">
                          {fmtInt(supData.messageCount)}
                          {supData.capped ? "+" : ""}
                        </p>
                        <p className="mt-1 text-[11px] font-bold text-slate-500">{t("رسالة فيها الكلمة", "messages match")}</p>
                      </div>
                      <div className="rounded-xl bg-slate-50 p-3 text-center">
                        <p className="text-3xl font-black tabular-nums text-slate-800">{fmtInt(supData.customerCount)}</p>
                        <p className="mt-1 text-[11px] font-bold text-slate-500">{t("عميل مختلف", "distinct customers")}</p>
                      </div>
                    </div>
                    {supData.sample.length > 0 ? (
                      <ul className="max-h-72 space-y-1.5 overflow-y-auto">
                        {supData.sample.map((h, i) => (
                          <li key={i} className="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-black text-slate-700">{h.name}</span>
                              <span className="shrink-0 text-[10px] font-bold text-slate-400">
                                {fmtStamp(h.at, locale)}
                                {h.owner ? ` · ${h.owner}` : ""}
                              </span>
                            </div>
                            <p dir="auto" className="mt-1 leading-5 text-slate-600">
                              {h.snippet}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="flex items-center justify-center rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs font-bold text-slate-400">
                        {t("مفيش رسائل مطابقة في الفترة دي.", "No matching messages in this period.")}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-slate-400">{t("اكتب كلمة (حرفين على الأقل) للبحث.", "Type a keyword (2+ chars) to search.")}</p>
                )}
              </div>
              <p className="mt-3 text-[11px] font-medium leading-5 text-slate-400">
                {t(
                  "بيبحث في الرسائل الواردة من عملاء الفريق خلال الفترة المختارة (مش خط الدعم الخاص).",
                  "Searches inbound messages from the team's own customers in the selected range (not the private support line).",
                )}
              </p>
            </section>

            {/* 8. AI performance analysis: reply quality, satisfaction, sales
                likelihood, and who needs training — per agent. */}
            <AiPerformancePanel />
          </div>
        )}
      </div>
    </div>
  );

  if (inheritTheme) return content;
  return (
    <div className="mc-redesign h-full" data-mc-theme="light">
      {content}
    </div>
  );
}

/*
 * This is the redesigned dashboard, src/components/campaign-dashboard-redesign.tsx. The pages on
 * the redesign import `CampaignDashboardRedesign`; src/components/campaign-dashboard.tsx keeps the
 * old dashboard, untouched, for every other account. `CampaignDashboard` is the same component
 * under the name it was built with.
 */
export { CampaignDashboardRedesign as CampaignDashboard };
