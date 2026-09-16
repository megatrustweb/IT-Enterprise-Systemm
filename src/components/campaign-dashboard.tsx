"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Download,
  Facebook,
  Flame,
  Loader2,
  MessageCircle,
  Timer,
  TrendingUp,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { AiPerformancePanel } from "@/components/ai-performance-panel";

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
type Analytics = {
  ok: boolean;
  slaMinutes: number;
  totals: { conversations: number; responseRate: number; avgResponseMinutes: number | null; responded: number };
  platform: { facebook: number; instagram: number; snapchat?: number; other: number };
  leadStatus: { hot: number; sale: number; cold: number };
  perDay: { day: string; count: number }[];
  agents: AgentRow[];
  agentOptions: { username: string; name: string }[];
};

function isoDaysAgo(base: string, days: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/* --------------------------- tiny SVG donut ------------------------------ */
function Donut({ data, size = 148 }: { data: { label: string; value: number; color: string }[]; size?: number }) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = size / 2 - 14;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-4">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
        <g transform={`translate(${size / 2},${size / 2}) rotate(-90)`}>
          <circle r={r} fill="none" stroke="#eef2f7" strokeWidth={16} />
          {total > 0 &&
            data.map((d, i) => {
              const frac = d.value / total;
              const dash = frac * c;
              const seg = (
                <circle key={i} r={r} fill="none" stroke={d.color} strokeWidth={16} strokeDasharray={`${dash} ${c - dash}`} strokeDashoffset={-offset} strokeLinecap="butt" />
              );
              offset += dash;
              return seg;
            })}
        </g>
        <text x="50%" y="47%" textAnchor="middle" className="fill-slate-800 text-lg font-black" dominantBaseline="middle">{total}</text>
        <text x="50%" y="62%" textAnchor="middle" className="fill-slate-400 text-[9px] font-bold" dominantBaseline="middle">{isAr ? "الإجمالي" : "Total"}</text>
      </svg>
      <div className="space-y-1.5">
        {data.map((d, i) => (
          <div key={i} className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <span className="h-3 w-3 rounded-sm" style={{ background: d.color }} />
            <span className="min-w-16">{d.label}</span>
            <span className="text-slate-900">{d.value}</span>
            <span className="text-slate-400">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </div>
        ))}
      </div>
    </div>
  );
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

function Bars({ data }: { data: { day: string; count: number }[] }) {
  const { language } = useLanguage();
  const max = Math.max(1, ...data.map((d) => d.count));
  if (!data.length) return <p className="py-8 text-center text-sm font-bold text-slate-400">{language === "ar" ? "لا توجد بيانات في الفترة المختارة" : "No data for the selected period"}</p>;
  return (
    <div className="flex h-40 items-end gap-2 overflow-x-auto pb-1">
      {data.map((d) => (
        <div key={d.day} className="flex w-10 shrink-0 flex-col items-center gap-1" title={`${d.day}: ${d.count}`}>
          <span className={`text-[10px] font-black ${d.count ? "text-slate-600" : "text-slate-300"}`}>{d.count}</span>
          <div className="flex w-6 items-end" style={{ height: 110 }}>
            <div className="w-full rounded-t-md bg-violet-500" style={{ height: `${(d.count / max) * 100}%`, minHeight: d.count ? 4 : 2, opacity: d.count ? 1 : 0.25 }} />
          </div>
          <span className="text-[9px] font-bold text-slate-400">{d.day.slice(5)}</span>
        </div>
      ))}
    </div>
  );
}

function KpiCard({ icon: Icon, label, value, sub, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; sub?: string; tone: string }) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2">
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}><Icon className="h-4 w-4" /></span>
        <span className="text-xs font-bold text-slate-500">{label}</span>
      </div>
      <p className="text-2xl font-black text-slate-900">{value}</p>
      {sub && <p className="mt-0.5 text-[11px] font-bold text-slate-400">{sub}</p>}
    </div>
  );
}

/* ------------------------------ component -------------------------------- */
export function CampaignDashboard() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const mins = (n: number | null) => (n != null ? `${n} ${isAr ? "د" : "m"}` : "—");

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [from, setFrom] = useState(() => isoDaysAgo(new Date().toISOString().slice(0, 10), 6));
  const [to, setTo] = useState(today);
  const [brand, setBrand] = useState("all");
  const [agent, setAgent] = useState("all");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  // `silent` = a background auto-refresh: update the numbers in place WITHOUT the
  // loading spinner, so the dashboard stays live (a new lead / an agent's reply shows
  // up on its own) but never flickers.
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setErr("");
    try {
      const q = new URLSearchParams({ from, to, brand, agent });
      const res = await fetch(`/api/campaign/analytics?${q.toString()}`);
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || "failed");
      setData(j as Analytics);
      setUpdatedAt(new Date());
    } catch {
      if (!silent) {
        setErr(isAr ? "فشل تحميل البيانات" : "Failed to load data");
        setData(null);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [from, to, brand, agent, isAr]);

  // Full load on mount / filter change.
  useEffect(() => {
    void load();
  }, [load]);

  // Live auto-refresh every 15s (silent). The component only mounts while the monitor
  // is on the Dashboard tab, so polling stops when she switches back to the inbox.
  useEffect(() => {
    const id = setInterval(() => void load(true), 15000);
    return () => clearInterval(id);
  }, [load]);

  const exportUrl = `/api/campaign/leads/export?${new URLSearchParams({ from, to, brand, agent, lang: language }).toString()}`;
  const agentOptions = data?.agentOptions || [];
  const quick = (days: number) => {
    setFrom(isoDaysAgo(today, days));
    setTo(today);
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-4" dir={isAr ? "rtl" : "ltr"}>
      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-400">{t("من", "From")}</label>
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-bold text-slate-700 outline-none focus:border-violet-300" />
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-400">{t("إلى", "To")}</label>
          <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-bold text-slate-700 outline-none focus:border-violet-300" />
        </div>
        <div className="flex gap-1">
          <button onClick={() => quick(0)} className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-200">{t("اليوم", "Today")}</button>
          <button onClick={() => quick(6)} className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-200">{t("7 أيام", "7 days")}</button>
          <button onClick={() => quick(29)} className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-600 hover:bg-slate-200">{t("30 يوم", "30 days")}</button>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-400">{t("البراند", "Brand")}</label>
          <select value={brand} onChange={(e) => setBrand(e.target.value)} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-bold text-slate-700 outline-none focus:border-violet-300">
            <option value="all">{t("كل البراندات", "All brands")}</option>
            <option value="birdie">Birdie</option>
            <option value="melsya">Melysa</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-[11px] font-bold text-slate-400">{t("الموظف", "Agent")}</label>
          <select value={agent} onChange={(e) => setAgent(e.target.value)} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm font-bold text-slate-700 outline-none focus:border-violet-300">
            <option value="all">{t("كل الموظفين", "All agents")}</option>
            {agentOptions.map((a) => (
              <option key={a.username} value={a.username}>{a.name}</option>
            ))}
          </select>
        </div>
        {updatedAt && (
          <span className="ms-auto inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-400">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            {t("مباشر", "Live")} • {updatedAt.toLocaleTimeString(isAr ? "ar-EG" : "en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </span>
        )}
        <a href={exportUrl} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-bold text-white transition hover:bg-emerald-700">
          <Download className="h-4 w-4" />{t("تصدير Excel", "Export Excel")}
        </a>
      </div>

      {err && <p className="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm font-bold text-rose-700">{err}</p>}
      {loading && (
        <div className="flex items-center justify-center gap-2 py-16 text-slate-400">
          <Loader2 className="h-5 w-5 animate-spin" />{t("جاري التحميل...", "Loading...")}
        </div>
      )}

      {!loading && data && (
        <>
          {/* KPI cards */}
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard icon={MessageCircle} label={t("إجمالي المحادثات", "Total conversations")} value={String(data.totals.conversations)} sub={t("عملاء تواصلوا في الفترة", "Customers who reached out")} tone="bg-violet-100 text-violet-700" />
            <KpiCard icon={TrendingUp} label={t(`نسبة الرد خلال ${data.slaMinutes} دقيقة`, `Response rate within ${data.slaMinutes} min`)} value={`${data.totals.responseRate}%`} sub={t(`${data.totals.responded} تم الرد عليهم`, `${data.totals.responded} responded`)} tone="bg-emerald-100 text-emerald-700" />
            <KpiCard icon={Timer} label={t("متوسط زمن الرد", "Avg. response time")} value={mins(data.totals.avgResponseMinutes)} sub={t("للردود ضمن المدة", "For in-time replies")} tone="bg-sky-100 text-sky-700" />
            <KpiCard icon={Flame} label={t("عملاء مهمّون / مبيعات", "Hot / Sales")} value={`${data.leadStatus.hot} / ${data.leadStatus.sale}`} sub={t(`${data.leadStatus.cold} عادي`, `${data.leadStatus.cold} regular`)} tone="bg-amber-100 text-amber-700" />
          </div>

          {/* Charts */}
          <div className="mb-4 grid gap-3 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-sm font-black text-slate-700"><Facebook className="h-4 w-4 text-blue-600" />{t("المصدر (المنصّة)", "Source (platform)")}</p>
              <Donut data={[
                { label: "Facebook", value: data.platform.facebook, color: "#1877f2" },
                { label: "Instagram", value: data.platform.instagram, color: "#e1306c" },
                { label: "Snapchat", value: data.platform.snapchat ?? 0, color: "#f5c400" },
                { label: t("أخرى", "Other"), value: data.platform.other, color: "#94a3b8" },
              ]} />
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-sm font-black text-slate-700"><Flame className="h-4 w-4 text-amber-500" />{t("حالة الليدز", "Lead status")}</p>
              <Donut data={[
                { label: t("مبيعات", "Sales"), value: data.leadStatus.sale, color: "#10b981" },
                { label: t("مهم (Hot)", "Hot"), value: data.leadStatus.hot, color: "#f59e0b" },
                { label: t("عادي", "Regular"), value: data.leadStatus.cold, color: "#94a3b8" },
              ]} />
            </div>
            <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-sm font-black text-slate-700"><BarChart3 className="h-4 w-4 text-violet-600" />{t("المحادثات باليوم", "Conversations per day")}</p>
              <Bars data={fillDailyRange(from, to, data.perDay)} />
            </div>
          </div>

          {/* Per-agent table */}
          <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
            <p className="border-b border-slate-100 px-4 py-3 text-sm font-black text-slate-700">{t("الأداء لكل موظف", "Per-agent performance")}</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50 text-[11px] font-black uppercase text-slate-400">
                    <th className="px-4 py-2 text-start">{t("الموظف", "Agent")}</th>
                    <th className="px-3 py-2 text-center">{t("المحادثات", "Conversations")}</th>
                    <th className="px-3 py-2 text-center">{t("نسبة الرد", "Response rate")}</th>
                    <th className="px-3 py-2 text-center">{t("متوسط الرد", "Avg. reply")}</th>
                    <th className="px-3 py-2 text-center">{t("مهم", "Hot")}</th>
                    <th className="px-3 py-2 text-center">{t("مبيعات", "Sales")}</th>
                    <th className="px-3 py-2 text-center">{t("عادي", "Regular")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.agents.length === 0 && (
                    <tr><td colSpan={7} className="px-4 py-8 text-center font-bold text-slate-400">{t("لا توجد بيانات", "No data")}</td></tr>
                  )}
                  {data.agents.map((a) => (
                    <tr key={a.username} className="border-b border-slate-50 last:border-0 hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-bold text-slate-700">{a.name}</td>
                      <td className="px-3 py-2.5 text-center font-black text-slate-800">{a.conversations}</td>
                      <td className="px-3 py-2.5 text-center">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-black ${a.responseRate >= 80 ? "bg-emerald-100 text-emerald-700" : a.responseRate >= 50 ? "bg-amber-100 text-amber-700" : "bg-rose-100 text-rose-700"}`}>{a.responseRate}%</span>
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-slate-600">{mins(a.avgResponseMinutes)}</td>
                      <td className="px-3 py-2.5 text-center font-bold text-amber-600">{a.hot}</td>
                      <td className="px-3 py-2.5 text-center font-bold text-emerald-600">{a.sale}</td>
                      <td className="px-3 py-2.5 text-center font-bold text-slate-400">{a.cold}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* AI performance analysis (OpenAI): reply quality, satisfaction, sales
              likelihood, and who needs training — per agent. */}
          <AiPerformancePanel />
        </>
      )}
    </div>
  );
}
