"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Phone, PhoneIncoming, PhoneOutgoing, PhoneMissed, Clock, BadgeDollarSign,
  TrendingUp, Users, RefreshCw, Loader2, ExternalLink, Package,
  Pause, Play, Download, FileAudio, MessageCircle, Megaphone, BarChart3, Smartphone, Radar, ShieldCheck, Target,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { ManagerRecordings } from "@/components/manager-recordings";
import { ModerationLinesManager } from "@/components/moderation-lines-manager";
import { BirdieSalesTargetsManager } from "@/components/birdie-sales-targets-manager";
import { CampaignsWorkspace } from "@/components/campaigns-workspace";
import { CampaignDashboard } from "@/components/campaign-dashboard";
import { CampaignDashboardRedesign } from "@/components/campaign-dashboard-redesign";
import { OdooEmbed } from "@/components/odoo-embed";
import { CallCenterAgentsManager } from "@/components/call-center-agents-manager";
import { TeamAgentsManager } from "@/components/team-agents-manager";
import { WhatsAppLinesBoard } from "@/components/whatsapp-lines-board";
import { LiveDashboard } from "@/components/live-dashboard";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import GatewayCallLog from "@/app/dashboard/calls/gateway/page";

type CallTotals = {
  total: number; inbound: number; outbound: number;
  answered: number; missed: number; talkSeconds: number;
};
type AgentCallStats = CallTotals & { username: string; name: string; extension: string | null };
type SalesReport = {
  totals: { amount: number; deals: number; currency: string };
  byModerator: { name: string; amount: number; deals: number }[];
  byProduct: { product: string; amount: number; deals: number }[];
  byBrand: { brand: string; amount: number; deals: number }[];
};
type RosterRow = {
  username: string; name: string; email: string | null;
  brand: string | null; region: string | null; team: string | null;
  role: string | null; status: string | null; sip_extension: string | null;
};
type DonationReport = {
  totals: { amount: number; count: number; currency: string };
  byType: { type: string; label: string; amount: number; count: number }[];
  byAgent: { name: string; amount: number; count: number }[];
  receipts: { receiptNo: string; donor: string; amount: number; type: string; method: string; date: string }[];
};
type Overview = {
  ok: boolean;
  window: { from: string; to: string; scope: string; period: string };
  calls: {
    totals: CallTotals;
    byAgent: AgentCallStats[];
    byDay: { day: string; total: number; answered: number; inbound: number }[];
    recent: { calldate: string; agent_name: string; direction: string; customer_number: string | null; billsec: number; disposition: string }[];
  };
  sales: SalesReport | null;
  donations: DonationReport | null;
  roster: RosterRow[];
};

type LiveCall = {
  extension: string; agent_username: string | null; agent_name: string | null;
  peer: string | null; direction: string; state: string; started_at: string;
};

type Scope = "all" | "egypt" | "ksa";
type Period = "today" | "month" | "all";

const card = "rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur";

/** The four product lines the call center sells, in display order. */
const PRODUCT_LINES = ["بيردي", "ميليسا", "ميس مون", "إيبوريا"] as const;
const LINE_EN: Record<string, string> = { "بيردي": "Birdie", "ميليسا": "Melsya", "ميس مون": "Mismon", "إيبوريا": "Iboria" };
const LINE_ACCENT: Record<string, string> = {
  "بيردي": "from-sky-500/10 to-sky-500/0 border-sky-200",
  "ميليسا": "from-fuchsia-500/10 to-fuchsia-500/0 border-fuchsia-200",
  "ميس مون": "from-amber-500/10 to-amber-500/0 border-amber-200",
  "إيبوريا": "from-emerald-500/10 to-emerald-500/0 border-emerald-200",
};

function fmtDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

export function CallCenterManagerDashboard() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  // Huda (m_518) — a lighter page: fewer tabs to render/fetch (Overview is calls
  // -focused, not her concern), the header's export/refresh controls dropped since
  // they belong to the Overview tab she no longer has, and her own tab order
  // (MegaChat dashboard, Chat, Campaigns, Agents). Read straight from localStorage
  // (same source every other per-user check in this app already uses), so this
  // costs no extra request.
  const [isHuda, setIsHuda] = useState(false);
  // Hoda herself (m_518): also Overview, Call recordings and the Odoo dashboard (2026-12-02).
  const [isHodaOnly, setIsHodaOnly] = useState(false);
  // Reem Youssif + Dr. Nessren: also the Moderation WhatsApp Lines page.
  const [isModManager, setIsModManager] = useState(false);

  const [view, setView] = useState<"overview" | "recordings" | "whatsapp" | "campaigns" | "agents" | "megachat" | "odoo" | "landline" | "lines" | "live" | "modlines" | "targets">("overview");
  const [scope, setScope] = useState<Scope>("all");
  const [period, setPeriod] = useState<Period>("month");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>("");

  // 2026-11-19: her page uses the MegaChat redesign (the agents' warm look), with
  // her other workspaces in its sidebar instead of the tab row. Light/dark is the
  // same per-browser choice the agents' pages keep in localStorage "mc_theme".
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    // Dr. Nessren (dr.nessren) has exactly Hoda's page since 2026-11-19.
    // Reem Youssif (reem.youssif) was given the same page on 2026-12-17.
    const signedInAs = (localStorage.getItem("ops_matrix_username") || "").toLowerCase().trim();
    const huda = signedInAs === "m_518" || signedInAs === "dr.nessren" || signedInAs === "reem.youssif";
    setIsHuda(huda);
    setIsHodaOnly(signedInAs === "m_518");
    setIsModManager(signedInAs === "dr.nessren" || signedInAs === "reem.youssif");
    // She has no Overview tab at all, so land her on her own first tab instead of a
    // view with nothing to show for it.
    if (huda) setView("megachat");
    try {
      const saved = localStorage.getItem("mc_theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* localStorage unavailable: keep the light theme */
    }
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: "dark" | "light" = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("mc_theme", next);
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const usingCustomRange = Boolean(customFrom && customTo);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      let url = `/api/call-center/manager/overview?scope=${scope}`;
      if (customFrom && customTo) {
        url += `&from=${customFrom}T00:00:00.000Z&to=${customTo}T23:59:59.999Z`;
      } else {
        url += `&period=${period}`;
      }
      const res = await fetch(url, { cache: "no-store" });
      const json = (await res.json()) as Overview & { error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("فشل التحميل", "Failed to load"));
    } finally { setLoading(false); }
  }, [scope, period, customFrom, customTo, isAr]);

  // Huda has no Overview tab to ever show this data, so skip fetching it for her.
  // Huda/Nessren see Overview only when Hoda opens it from her sidebar (2026-12-02).
  const needOverview = !isHuda || view === "overview";
  useEffect(() => { if (needOverview) void load(); }, [load, needOverview]);

  // ---- LIVE board: poll active calls every 3s + a 1s tick for the timers ----
  const [live, setLive] = useState<LiveCall[]>([]);
  const [nowMs, setNowMs] = useState(() => 0);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const r = await fetch("/api/calls/live", { cache: "no-store" });
        const j = await r.json();
        if (alive && j.ok) setLive(j.live as LiveCall[]);
      } catch { /* ignore */ }
    };
    void tick();
    const id = window.setInterval(tick, 3000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // ---- manager control: pause / activate an agent ----
  const [busyAgent, setBusyAgent] = useState<string>("");
  const toggleAgent = useCallback(async (username: string, currentStatus: string) => {
    const action = (currentStatus || "active") === "active" ? "pause" : "activate";
    setBusyAgent(username);
    try {
      const res = await fetch("/api/call-center/manager/agent", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, action }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      setData((prev) => prev ? {
        ...prev,
        roster: prev.roster.map((r) => r.username === username ? { ...r, status: json.agent?.status ?? r.status } : r),
      } : prev);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("فشل تغيير الحالة", "Failed to change status"));
    } finally { setBusyAgent(""); }
  }, [isAr]);

  // ---- CSV export of the current leaderboard ----
  const exportCsv = useCallback(() => {
    const rows = data?.calls.byAgent ?? [];
    const header = ["username", "name", "extension", "total", "inbound", "outbound", "answered", "missed", "talk_seconds"];
    const lines = [header.join(",")].concat(
      rows.map((a) => [a.username, `"${(a.name || "").replace(/"/g, '""')}"`, a.extension || "", a.total, a.inbound, a.outbound, a.answered, a.missed, a.talkSeconds].join(",")),
    );
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `call-center-${scope}-${period}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [data, scope, period]);

  // ---- manager control: reassign all of one agent's customers to another ----
  const [reassignFrom, setReassignFrom] = useState("");
  const [reassignTo, setReassignTo] = useState("");
  const [reassigning, setReassigning] = useState(false);
  const [reassignMsg, setReassignMsg] = useState("");
  const doReassign = useCallback(async () => {
    if (!reassignFrom || !reassignTo || reassignFrom === reassignTo) {
      setReassignMsg(t("اختر وكيلين مختلفين", "Pick two different agents")); return;
    }
    setReassigning(true); setReassignMsg("");
    try {
      const res = await fetch("/api/call-center/manager/reassign", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ from: reassignFrom, to: reassignTo }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      setReassignMsg(t(`تم نقل ${json.moved} عميل`, `Moved ${json.moved} customers`));
      setReassignFrom(""); setReassignTo("");
    } catch (e) {
      setReassignMsg(e instanceof Error ? e.message : t("فشل", "Failed"));
    } finally { setReassigning(false); }
  }, [reassignFrom, reassignTo, isAr]);

  // ---- ministry receipts export (Sanad donations) ----
  const exportReceipts = useCallback(() => {
    const rows = data?.donations?.receipts ?? [];
    const header = ["receipt_no", "donor", "amount_egp", "type", "method", "date"];
    const esc = (s: string) => `"${(s || "").replace(/"/g, '""')}"`;
    const lines = [header.join(",")].concat(
      rows.map((r) => [esc(r.receiptNo), esc(r.donor), r.amount, esc(r.type), esc(r.method), esc(r.date)].join(",")),
    );
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sanad-donations-${period}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }, [data, period]);

  const calls = data?.calls.totals;
  const sales = data?.sales;
  const donations = data?.donations;

  const conversion = useMemo(() => {
    if (!calls || !sales) return null;
    const denom = calls.answered || calls.total;
    if (!denom) return null;
    return (sales.totals.deals / denom) * 100;
  }, [calls, sales]);

  // Map product line → sales row (byBrand uses the same Arabic line labels).
  const lineSales = useMemo(() => {
    const m = new Map<string, { amount: number; deals: number }>();
    for (const b of sales?.byBrand ?? []) m.set(b.brand, { amount: b.amount, deals: b.deals });
    return m;
  }, [sales]);

  const statusByUser = useMemo(() => {
    const m = new Map<string, RosterRow>();
    for (const r of data?.roster ?? []) m.set(r.username, r);
    return m;
  }, [data]);

  // Sanad (Egypt) deals in Egyptian Pounds; the product lines (KSA/UAE) in SAR.
  const currency = scope === "egypt" ? "EGP" : (sales?.totals.currency || "SAR");
  const money = (n: number) => `${Math.round(n).toLocaleString("en-US")} ${currency}`;

  // Huda (m_518): the whole page is the redesigned MegaChat workspace. Her four
  // workspaces stay exactly the same components with the same permissions; only
  // where she picks them changed (the sidebar's "Management" section instead of
  // the tab row). "Chat" is simply the inbox itself.
  // The Overview tab's body: shared by the classic page and Hoda's redesigned one (2026-12-02).
  const renderOverview = () => (
      <>
      {/* Filter chips */}

      {/* Filter chips */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {([["all", t("الكل", "All")], ["egypt", t("مصر", "Egypt")], ["ksa", t("السعودية/الإمارات", "KSA/UAE")]] as [Scope, string][]).map(([v, label]) => (
            <button key={v} onClick={() => setScope(v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${scope === v ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {([["today", t("اليوم", "Today")], ["month", t("الشهر", "Month")], ["all", t("الكل", "All")]] as [Period, string][]).map(([v, label]) => (
            <button key={v} onClick={() => { setPeriod(v); setCustomFrom(""); setCustomTo(""); }}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${period === v && !usingCustomRange ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              {label}
            </button>
          ))}
        </div>

        {/* Custom date range */}
        <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 py-1">
          <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)}
            className="rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-600" />
          <span className="text-slate-400">→</span>
          <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)}
            className="rounded-md border border-slate-200 px-2 py-1 text-sm text-slate-600" />
          {usingCustomRange && (
            <button onClick={() => { setCustomFrom(""); setCustomTo(""); }}
              className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-slate-100">✕</button>
          )}
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {/* KPI band */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Kpi icon={<Phone className="h-5 w-5" />} label={t("إجمالي المكالمات", "Total calls")} value={calls?.total ?? 0} tone="indigo" />
        <Kpi icon={<PhoneIncoming className="h-5 w-5" />} label={t("واردة", "Inbound")} value={calls?.inbound ?? 0} tone="sky" />
        <Kpi icon={<PhoneOutgoing className="h-5 w-5" />} label={t("صادرة", "Outbound")} value={calls?.outbound ?? 0} tone="violet" />
        <Kpi icon={<PhoneMissed className="h-5 w-5" />} label={t("فائتة", "Missed")} value={calls?.missed ?? 0} tone="rose" />
        <Kpi icon={<Clock className="h-5 w-5" />} label={t("مدة الكلام", "Talk time")} value={fmtDuration(calls?.talkSeconds ?? 0)} tone="amber" />
        <Kpi icon={<BadgeDollarSign className="h-5 w-5" />} label={scope === "egypt" ? t("تبرعات", "Donations") : t("مبيعات", "Sales")} value={money((scope === "egypt" ? donations?.totals.amount : sales?.totals.amount) ?? 0)} tone="emerald" />
      </div>

      {/* LIVE board — who is on a call right now */}
      <div className={card}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            {t("مباشر — على مكالمة الآن", "Live — on a call now")}
          </h2>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-700">{live.length}</span>
        </div>
        {live.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-400">{t("لا توجد مكالمات جارية الآن", "No calls in progress right now")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {live.map((c) => {
              const elapsed = Math.max(0, Math.floor((nowMs - new Date(c.started_at).getTime()) / 1000));
              const inbound = c.direction === "in";
              return (
                <div key={c.extension} className="rounded-xl border border-emerald-200 bg-gradient-to-b from-emerald-50 to-white p-4">
                  <div className="flex items-center justify-between">
                    <div className="font-semibold text-slate-800">{c.agent_name || c.agent_username || `☎ ${c.extension}`}</div>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${inbound ? "bg-sky-100 text-sky-700" : "bg-violet-100 text-violet-700"}`}>
                      {inbound ? <PhoneIncoming className="h-3 w-3" /> : <PhoneOutgoing className="h-3 w-3" />}
                      {inbound ? t("وارد", "In") : t("صادر", "Out")}
                    </span>
                  </div>
                  <div className="mt-1 text-sm text-slate-500" dir="ltr">
                    ☎ {c.extension}{c.peer ? ` · ${c.peer}` : ""}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${c.state === "up" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                      {c.state === "up" ? t("جارية", "On call") : t("رنين", "Ringing")}
                    </span>
                    <span className="font-mono text-sm font-bold text-slate-700">{fmtDuration(nowMs ? elapsed : 0)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Product-line breakdown (KSA/UAE product lines only — Sanad is donations) */}
      {scope !== "egypt" && (
      <div className={card}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
            <Package className="h-5 w-5 text-indigo-600" /> {t("حسب خط المنتج", "By product line")}
          </h2>
          {conversion != null && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
              <TrendingUp className="h-3.5 w-3.5" /> {t("تحويل", "Conversion")} {conversion.toFixed(1)}%
            </span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PRODUCT_LINES.map((line) => {
            const s = lineSales.get(line);
            return (
              <div key={line} className={`rounded-xl border bg-gradient-to-b ${LINE_ACCENT[line]} p-4`}>
                <div className="text-sm font-semibold text-slate-700">{isAr ? line : LINE_EN[line]}</div>
                <div className="mt-2 text-2xl font-bold text-slate-900">{s ? money(s.amount) : money(0)}</div>
                <div className="mt-1 text-xs text-slate-500">{s?.deals ?? 0} {t("صفقة", "deals")}</div>
              </div>
            );
          })}
        </div>
        {!sales && (
          <p className="mt-3 text-xs text-slate-400">
            {t("مبيعات أودو غير متاحة حاليًا (سيتم ملؤها مع تفعيل تسجيل البيع بالمنتج).",
               "Odoo sales unavailable (fills in once product-linked sales are enabled).")}
          </p>
        )}
      </div>
      )}

      {/* Sanad donations report (Egypt scope only) */}
      {scope === "egypt" && donations && (
        <div className={card}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
              <BadgeDollarSign className="h-5 w-5 text-emerald-600" /> {t("تقرير تبرعات سند", "Sanad donations report")}
            </h2>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-emerald-50 px-3 py-1 text-sm font-bold text-emerald-700">
                {t("الإجمالي", "Total")}: {money(donations.totals.amount)} · {donations.totals.count} {t("إيصال", "receipts")}
              </span>
              <button onClick={exportReceipts} disabled={!donations.receipts.length}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                <Download className="h-4 w-4" /> {t("تصدير كشف الوزارة", "Export ministry sheet")}
              </button>
            </div>
          </div>
          {/* by type */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {donations.byType.map((tp) => (
              <div key={tp.type} className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-4">
                <div className="text-sm font-semibold text-slate-700">{tp.label}</div>
                <div className="mt-1 text-xl font-bold text-slate-900">{money(tp.amount)}</div>
                <div className="text-xs text-slate-500">{tp.count} {t("تبرع", "donations")}</div>
              </div>
            ))}
            {donations.byType.length === 0 && (
              <p className="col-span-full text-sm text-slate-400">{t("لا توجد تبرعات في هذه الفترة", "No donations in this period")}</p>
            )}
          </div>
          {/* by agent */}
          {donations.byAgent.length > 0 && (
            <div className="mt-4">
              <h3 className="mb-2 text-sm font-semibold text-slate-600">{t("حسب الوكيل", "By agent")}</h3>
              <div className="space-y-2">
                {donations.byAgent.map((a) => (
                  <div key={a.name} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <span className="font-medium text-slate-700">{a.name}</span>
                    <span className="text-slate-500">{a.count} · <span className="font-semibold text-slate-800">{money(a.amount)}</span></span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Daily trend */}
      {(data?.calls.byDay?.length ?? 0) > 1 && (
        <div className={card}>
          <h2 className="mb-4 text-lg font-semibold text-slate-800 flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-indigo-600" /> {t("اتجاه المكالمات اليومي", "Daily call trend")}
          </h2>
          <TrendChart days={data!.calls.byDay} isAr={isAr} />
        </div>
      )}

      {/* Agent leaderboard */}
      <div className={card}>
        <h2 className="mb-4 text-lg font-semibold text-slate-800 flex items-center gap-2">
          <Users className="h-5 w-5 text-indigo-600" /> {t("ترتيب الوكلاء", "Agent leaderboard")}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-start text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 text-start">{t("الوكيل", "Agent")}</th>
                <th className="px-3 py-2">{t("الخط", "Line")}</th>
                <th className="px-3 py-2">{t("إجمالي", "Total")}</th>
                <th className="px-3 py-2">{t("وارد", "In")}</th>
                <th className="px-3 py-2">{t("صادر", "Out")}</th>
                <th className="px-3 py-2">{t("مجابة", "Answered")}</th>
                <th className="px-3 py-2">{t("فائتة", "Missed")}</th>
                <th className="px-3 py-2">{t("مدة", "Talk")}</th>
                <th className="px-3 py-2">{t("الحالة", "Status")}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.calls.byAgent ?? []).map((a) => {
                const r = statusByUser.get(a.username);
                return (
                  <tr key={a.username} className="border-b border-slate-100 hover:bg-slate-50/60">
                    <td className="px-3 py-2 text-start">
                      <div className="font-medium text-slate-800">{a.name}</div>
                      <div className="text-xs text-slate-400">{a.username}{a.extension ? ` · ☎ ${a.extension}` : ""}</div>
                    </td>
                    <td className="px-3 py-2 text-center text-slate-600">{r?.brand || "—"}</td>
                    <td className="px-3 py-2 text-center font-semibold text-slate-800">{a.total}</td>
                    <td className="px-3 py-2 text-center text-sky-600">{a.inbound}</td>
                    <td className="px-3 py-2 text-center text-violet-600">{a.outbound}</td>
                    <td className="px-3 py-2 text-center text-emerald-600">{a.answered}</td>
                    <td className="px-3 py-2 text-center text-rose-500">{a.missed}</td>
                    <td className="px-3 py-2 text-center text-slate-600">{fmtDuration(a.talkSeconds)}</td>
                    <td className="px-3 py-2 text-center">
                      <div className="inline-flex items-center gap-2">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                          (r?.status || "active") === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                          {(r?.status || "active") === "active" ? t("نشط", "Active") : t("موقوف", "Paused")}
                        </span>
                        {r && (
                          <button
                            onClick={() => void toggleAgent(a.username, r.status || "active")}
                            disabled={busyAgent === a.username}
                            title={(r.status || "active") === "active" ? t("إيقاف", "Pause") : t("تفعيل", "Activate")}
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-md border transition disabled:opacity-50 ${
                              (r.status || "active") === "active"
                                ? "border-rose-200 text-rose-600 hover:bg-rose-50"
                                : "border-emerald-200 text-emerald-600 hover:bg-emerald-50"}`}
                          >
                            {busyAgent === a.username
                              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              : (r.status || "active") === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && (data?.calls.byAgent?.length ?? 0) === 0 && (
                <tr><td colSpan={9} className="px-3 py-8 text-center text-slate-400">{t("لا توجد مكالمات في هذه الفترة", "No calls in this period")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Real call log (CDR) — individual records */}
      <div className={card}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
            <Phone className="h-5 w-5 text-indigo-600" /> {t("سجل المكالمات (فعلي)", "Call log (real CDR)")}
          </h2>
          <span className="text-xs text-slate-400">{t("آخر", "latest")} {data?.calls.recent?.length ?? 0}</span>
        </div>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 text-start">{t("الوقت", "Time")}</th>
                <th className="px-3 py-2 text-start">{t("الوكيل", "Agent")}</th>
                <th className="px-3 py-2">{t("الاتجاه", "Dir")}</th>
                <th className="px-3 py-2 text-start">{t("الرقم", "Number")}</th>
                <th className="px-3 py-2">{t("المدة", "Talk")}</th>
                <th className="px-3 py-2">{t("الحالة", "Result")}</th>
              </tr>
            </thead>
            <tbody>
              {(data?.calls.recent ?? []).map((c, i) => {
                const d = c.calldate ? new Date(c.calldate) : null;
                const when = d ? `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "—";
                const ans = c.disposition === "ANSWERED";
                const inbound = c.direction === "in";
                return (
                  <tr key={`${c.calldate}-${i}`} className="border-b border-slate-100 hover:bg-slate-50/60">
                    <td className="px-3 py-1.5 text-start font-mono text-xs text-slate-500" dir="ltr">{when}</td>
                    <td className="px-3 py-1.5 text-start text-slate-700">{c.agent_name}</td>
                    <td className="px-3 py-1.5 text-center">
                      {inbound ? <PhoneIncoming className="mx-auto h-3.5 w-3.5 text-sky-600" /> : <PhoneOutgoing className="mx-auto h-3.5 w-3.5 text-violet-600" />}
                    </td>
                    <td className="px-3 py-1.5 text-start font-mono text-xs text-slate-600" dir="ltr">{c.customer_number || "—"}</td>
                    <td className="px-3 py-1.5 text-center text-slate-600">{c.billsec > 0 ? fmtDuration(c.billsec) : "—"}</td>
                    <td className="px-3 py-1.5 text-center">
                      <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${ans ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"}`}>
                        {ans ? t("مُجابة", "Answered") : (c.disposition === "NO ANSWER" ? t("لم يُرد", "No answer") : c.disposition === "BUSY" ? t("مشغول", "Busy") : t("فشل", "Failed"))}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {!loading && (data?.calls.recent?.length ?? 0) === 0 && (
                <tr><td colSpan={6} className="px-3 py-8 text-center text-slate-400">{t("لا توجد مكالمات في هذه الفترة", "No calls in this period")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Sales breakdown (from Odoo confirmed sale orders) */}
      {sales && (sales.byProduct.length > 0 || sales.byModerator.length > 0) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className={card}>
            <h2 className="mb-4 text-lg font-semibold text-slate-800 flex items-center gap-2">
              <Package className="h-5 w-5 text-emerald-600" /> {t("المبيعات حسب المنتج", "Sales by product")}
            </h2>
            <div className="space-y-2">
              {sales.byProduct.slice(0, 12).map((p) => (
                <div key={p.product} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-700">{p.product}</span>
                  <span className="text-slate-500">{p.deals} · <span className="font-semibold text-slate-800">{money(p.amount)}</span></span>
                </div>
              ))}
              {sales.byProduct.length === 0 && <p className="text-sm text-slate-400">{t("لا توجد مبيعات بمنتج مربوط بعد", "No product-linked sales yet")}</p>}
            </div>
          </div>
          <div className={card}>
            <h2 className="mb-4 text-lg font-semibold text-slate-800 flex items-center gap-2">
              <BadgeDollarSign className="h-5 w-5 text-emerald-600" /> {t("المبيعات حسب الوكيل", "Sales by agent")}
            </h2>
            <div className="space-y-2">
              {sales.byModerator.slice(0, 12).map((m) => (
                <div key={m.name} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-700">{m.name}</span>
                  <span className="text-slate-500">{m.deals} · <span className="font-semibold text-slate-800">{money(m.amount)}</span></span>
                </div>
              ))}
              {sales.byModerator.length === 0 && <p className="text-sm text-slate-400">{t("لا توجد مبيعات بعد", "No sales yet")}</p>}
            </div>
          </div>
        </div>
      )}

      {/* Manager control: reassign a whole book of customers between agents */}
      <div className={card}>
        <h2 className="mb-1 text-lg font-semibold text-slate-800 flex items-center gap-2">
          <Users className="h-5 w-5 text-amber-600" /> {t("إعادة توزيع ملكية العملاء", "Reassign customer ownership")}
        </h2>
        <p className="mb-4 text-sm text-slate-500">
          {t("انقل كل عملاء وكيل لوكيل آخر (مثلاً عند خروج وكيل).", "Move every customer from one agent to another (e.g. when an agent leaves).")}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">{t("من الوكيل", "From agent")}</label>
            <select value={reassignFrom} onChange={(e) => setReassignFrom(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm min-w-[200px]">
              <option value="">{t("اختر…", "Select…")}</option>
              {(data?.roster ?? []).map((r) => <option key={r.username} value={r.username}>{r.name} ({r.username})</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">{t("إلى الوكيل", "To agent")}</label>
            <select value={reassignTo} onChange={(e) => setReassignTo(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm min-w-[200px]">
              <option value="">{t("اختر…", "Select…")}</option>
              {(data?.roster ?? []).filter((r) => r.username !== reassignFrom).map((r) => <option key={r.username} value={r.username}>{r.name} ({r.username})</option>)}
            </select>
          </div>
          <button
            onClick={() => void doReassign()}
            disabled={reassigning || !reassignFrom || !reassignTo}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {reassigning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
            {t("نقل", "Move")}
          </button>
          {reassignMsg && <span className="text-sm text-slate-600">{reassignMsg}</span>}
        </div>
      </div>
      </>
  );

  if (isHuda) {
    return (
      <OmnichannelInboxWorkspace
        enableCalling={false}
        theme={theme}
        onToggleTheme={toggleTheme}
        forceRedesign
        sideNavExtras={[
          ...(isHodaOnly
            ? [
                { key: "overview", label: t("نظرة عامة", "Overview"), icon: TrendingUp },
                { key: "recordings", label: t("تسجيلات المكالمات", "Call recordings"), icon: FileAudio },
              ]
            : []),
          // Odoo follow-up dashboard: Hoda (m_518), Dr. Nessren and Reem — every isHuda manager (2026-12-17).
          { key: "odoo", label: t("داشبورد أودو", "Odoo dashboard"), icon: ExternalLink },
          { key: "megachat", label: t("داشبورد ميجا شات", "MegaChat dashboard"), icon: BarChart3 },
          { key: "campaigns", label: t("حملات واتساب", "WhatsApp Campaigns"), icon: Megaphone },
          { key: "agents", label: t("الإيجنتس", "Agents"), icon: Users },
          { key: "lines", label: t("الخطوط", "Lines"), icon: Smartphone },
          { key: "live", label: t("لايف داشبورد", "Live dashboard"), icon: Radar },
          // Reem + Dr. Nessren: the sales-target tracker and the moderation lines page.
          ...(isModManager
            ? [
                { key: "targets", label: t("تارجت المبيعات", "Sales targets"), icon: Target },
                { key: "modlines", label: t("خطوط واتساب المودريشن", "Moderation WhatsApp Lines"), icon: ShieldCheck },
              ]
            : []),
        ]}
        activeExtra={view === "megachat" || view === "campaigns" || view === "agents" || view === "lines" || view === "live" || view === "odoo" || view === "targets" || view === "modlines" || (isHodaOnly && (view === "overview" || view === "recordings")) ? view : null}
        onSelectExtra={(key) => setView(key === "megachat" || key === "campaigns" || key === "agents" || key === "lines" || key === "live" || key === "odoo" || key === "targets" || key === "modlines" || (isHodaOnly && (key === "overview" || key === "recordings")) ? key : "whatsapp")}
        extraContent={
          isHodaOnly && view === "overview" ? (
            // The classic Overview (calls, live board, product lines, leaderboard), light look.
            <div className="mc-redesign min-h-full space-y-6 p-4" data-mc-theme="light" dir={isAr ? "rtl" : "ltr"}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-xl font-bold text-slate-800">
                  <TrendingUp className="h-5 w-5 text-indigo-600" />
                  {t("نظرة عامة", "Overview")}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    onClick={exportCsv}
                    disabled={!data?.calls.byAgent?.length}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" /> {t("تصدير CSV", "Export CSV")}
                  </button>
                  <button
                    onClick={() => void load()}
                    disabled={loading}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                    {t("تحديث", "Refresh")}
                  </button>
                </div>
              </div>
              {renderOverview()}
            </div>
          ) : isHodaOnly && view === "recordings" ? (
            <div className="mc-redesign min-h-full p-4" data-mc-theme="light" dir={isAr ? "rtl" : "ltr"}>
              <ManagerRecordings />
            </div>
          ) : view === "odoo" ? (
            // Opens as her own Odoo user (SSO), in her page's language.
            <div className="min-h-full p-3">
              <OdooEmbed path="/web#action=crm.crm_lead_action_pipeline" title="Odoo" height="calc(100vh - 110px)" />
            </div>
          ) : view === "megachat" ? (
            <CampaignDashboardRedesign inheritTheme />
          ) : view === "campaigns" ? (
            // Built for the light look only (indigo/emerald accents, unset text
            // colors), so it keeps the light palette even when she switches the
            // page to dark: readable either way.
            <div className="mc-redesign min-h-full p-4" data-mc-theme="light">
              <CampaignsWorkspace />
            </div>
          ) : view === "agents" ? (
            // The new Agents page: follows the page theme and fills the pane.
            <TeamAgentsManager />
          ) : view === "lines" ? (
            // Every WhatsApp line: state, connected-for counter, re-link (same theme rules).
            <WhatsAppLinesBoard />
          ) : view === "live" ? (
            // Every message as it happens, in 3D. Its own night look in either page theme.
            <LiveDashboard />
          ) : view === "targets" ? (
            // The sales-target tracker (set targets, confirm installs, commissions).
            <div className="mc-redesign min-h-full p-4" data-mc-theme="light" dir={isAr ? "rtl" : "ltr"}>
              <BirdieSalesTargetsManager />
            </div>
          ) : view === "modlines" ? (
            // Add / link the moderation lines and import their backups. Forced to the
            // light redesign palette (like Sales targets / Campaigns) so it never
            // inherits the washed-out dark look.
            <div className="mc-redesign min-h-full p-4" data-mc-theme="light" dir={isAr ? "rtl" : "ltr"}>
              <ModerationLinesManager />
            </div>
          ) : null
        }
      />
    );
  }

  return (
    <div className="space-y-6" dir={isAr ? "rtl" : "ltr"}>
      {/* Header + filters — dropped for Huda (m_518), see isHuda above. */}
      {!isHuda && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <Users className="h-6 w-6 text-indigo-600" />
            {t("لوحة مدير الكول سنتر", "Call Center Manager")}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {t("كل الوكلاء والمناطق والمنتجات في مكان واحد", "All agents, regions and products in one place")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {view === "overview" && (
            <button
              onClick={exportCsv}
              disabled={!data?.calls.byAgent?.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-4 w-4" /> {t("تصدير CSV", "Export CSV")}
            </button>
          )}
          <button
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {t("تحديث", "Refresh")}
          </button>
        </div>
      </div>
      )}

      {/* View tabs — Overview/recordings/odoo/landline dropped for Huda (m_518):
          fewer tabs to render, and she never navigates into those heavier embeds.
          Her remaining four keep her own requested order (MegaChat, Chat, Campaigns,
          Agents) instead of this array's default order. */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 pb-2">
        {([["overview", t("نظرة عامة", "Overview")], ["recordings", t("تسجيلات المكالمات", "Call recordings")], ["whatsapp", t("الشات (واتساب)", "Chat (WhatsApp)")], ["campaigns", t("حملات واتساب", "WhatsApp Campaigns")], ["agents", t("الوكلاء", "Agents")], ["megachat", t("داشبورد ميجا شات", "MegaChat dashboard")], ["odoo", t("داشبورد أودو", "Odoo dashboard")], ["landline", t("سجل الخطوط الأرضية", "Landline call log")], ["lines", t("خطوط الواتساب", "WhatsApp lines")], ["live", t("لايف داشبورد", "Live dashboard")]] as ["overview" | "recordings" | "whatsapp" | "campaigns" | "agents" | "megachat" | "odoo" | "landline" | "lines" | "live", string][])
          .filter(([v]) => !isHuda || !["recordings", "odoo", "landline", "overview"].includes(v))
          .sort((a, b) => {
            if (!isHuda) return 0;
            const hudaOrder = ["megachat", "whatsapp", "campaigns", "agents"];
            return hudaOrder.indexOf(a[0]) - hudaOrder.indexOf(b[0]);
          })
          .map(([v, label]) => (
          <button key={v} onClick={() => setView(v)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold transition ${view === v ? "bg-indigo-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}>
            {v === "recordings" && <FileAudio className="h-4 w-4" />}
            {v === "whatsapp" && <MessageCircle className="h-4 w-4" />}
            {v === "campaigns" && <Megaphone className="h-4 w-4" />}
            {v === "agents" && <Users className="h-4 w-4" />}
            {v === "megachat" && <BarChart3 className="h-4 w-4" />}
            {v === "odoo" && <ExternalLink className="h-4 w-4" />}
            {v === "lines" && <Smartphone className="h-4 w-4" />}
            {v === "live" && <Radar className="h-4 w-4" />}
            {label}
          </button>
        ))}
      </div>

      {/* Recordings tab */}
      {view === "recordings" && <ManagerRecordings />}

      {/* WhatsApp/chat control. This manager now oversees every team, not just
          call-center, so this is the exact same MegaChat view (header, channel
          switcher, and its own Dashboard/Campaigns tabs included) rather than
          the call-center-only, chrome-stripped embed it used to be. */}
      {view === "whatsapp" && <OmnichannelInboxWorkspace enableCalling={false} />}

      {/* WhatsApp Campaigns — the manager owns campaigns for the sales lines. */}
      {view === "campaigns" && <CampaignsWorkspace />}

      {/* Agents tab — onboard / manage call-center agents */}
      {view === "agents" && <CallCenterAgentsManager />}

      {/* SIM / lines control (moved here from the old Call Center landing). */}
      {/* The MegaChat campaign dashboard — the same analytics the read-only campaign
          monitor watches, in place of the SIM-lines panel the manager never used. It
          needs no props, and /api/campaign/analytics already answers a call-center
          manager (canManageCallCenter), so there is nothing to widen. The SIM panel
          itself still lives at /dashboard/crm/call-center-sim. */}
      {view === "megachat" && (
        <div className="h-[78vh] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          <CampaignDashboard />
        </div>
      )}

      {/* The gateway's own call log, reusing the IT page rather than a second
          copy of it — one query, one export, one place to fix. It opens
          filtered to the two extensions that carry the line. */}
      {view === "landline" && <GatewayCallLog />}

      {/* Every WhatsApp line (state, connected-for counter, re-link). The API answers only the
          owner and the call-center managers; anyone else sees the page's own refusal. */}
      {view === "lines" && (
        <div className="mc-redesign overflow-hidden rounded-3xl border border-slate-200" data-mc-theme="light">
          <WhatsAppLinesBoard />
        </div>
      )}

      {/* The Live Dashboard: every message in MegaChat as it happens. Same gate as Lines. */}
      {view === "live" && (
        <div className="h-[80vh] min-h-[640px] overflow-hidden rounded-3xl border border-slate-800">
          <LiveDashboard />
        </div>
      )}

      {/* Odoo dashboard tab (SSO auto-login as the manager) */}
      {view === "odoo" && (
        <OdooEmbed path="/web#action=crm.crm_lead_action_pipeline" title="Odoo" note={t("داشبورد أودو — يفتح بحسابك كمدير", "Odoo dashboard — opens as you (manager)")} height="78vh" />
      )}

      {view === "overview" && renderOverview()}
    </div>
  );
}

function Kpi({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: React.ReactNode; tone: string }) {
  const tones: Record<string, string> = {
    indigo: "text-indigo-600 bg-indigo-50",
    sky: "text-sky-600 bg-sky-50",
    violet: "text-violet-600 bg-violet-50",
    rose: "text-rose-600 bg-rose-50",
    amber: "text-amber-600 bg-amber-50",
    emerald: "text-emerald-600 bg-emerald-50",
  };
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-[0_6px_18px_rgba(15,23,42,0.05)]">
      <div className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${tones[tone] || tones.indigo}`}>{icon}</div>
      <div className="mt-3 text-xl font-bold text-slate-900">{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  );
}

function TrendChart({ days, isAr }: { days: { day: string; total: number; answered: number; inbound: number }[]; isAr: boolean }) {
  const shown = days.slice(-45);
  const max = Math.max(1, ...shown.map((d) => d.total));
  const H = 170; // plot height in px
  // y-axis gridlines at 0/25/50/75/100%
  const gridVals = [1, 0.75, 0.5, 0.25, 0].map((f) => Math.round(max * f));
  // show a date label roughly every ~14 bars so they don't collide
  const labelEvery = shown.length <= 16 ? 1 : Math.ceil(shown.length / 12);

  return (
    <div dir="ltr">
      <div className="flex" style={{ height: H + 26 }}>
        {/* y-axis scale */}
        <div className="flex w-10 flex-col justify-between pe-1 text-end text-[10px] text-slate-400" style={{ height: H }}>
          {gridVals.map((v, i) => <div key={i} className="leading-none">{v}</div>)}
        </div>
        {/* plot */}
        <div className="relative flex-1">
          {/* gridlines */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: H }}>
            {gridVals.map((_, i) => <div key={i} className="border-t border-dashed border-slate-100" />)}
          </div>
          {/* bars */}
          <div className="relative flex items-end gap-[3px]" style={{ height: H }}>
            {shown.map((d) => {
              const totalH = Math.max(2, Math.round((d.total / max) * H));
              const ansH = Math.round((d.answered / max) * H);
              const missed = d.total - d.answered;
              return (
                <div key={d.day} className="group relative flex flex-1 items-end justify-center" style={{ height: H }}>
                  {/* tooltip */}
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] text-white shadow-lg group-hover:block">
                    <div className="font-bold">{d.day}</div>
                    <div>{isAr ? "إجمالي" : "Total"}: {d.total} · {isAr ? "مجابة" : "Ans"}: {d.answered} · {isAr ? "فايتة" : "Missed"}: {missed}</div>
                  </div>
                  <div className="relative w-full max-w-[26px] rounded-t bg-slate-200 transition group-hover:bg-slate-300" style={{ height: totalH }}>
                    <div className="absolute bottom-0 w-full rounded-t bg-emerald-500" style={{ height: Math.min(ansH, totalH) }} />
                  </div>
                </div>
              );
            })}
          </div>
          {/* x-axis date labels */}
          <div className="flex gap-[3px] pt-1">
            {shown.map((d, i) => (
              <div key={d.day} className="flex-1 text-center text-[9px] text-slate-400">
                {i % labelEvery === 0 ? d.day.slice(5) : ""}
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center gap-4 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded bg-emerald-500" /> {isAr ? "مجابة" : "Answered"}</span>
        <span className="inline-flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded bg-slate-200" /> {isAr ? "غير مجابة" : "Unanswered"}</span>
        <span className="ms-auto">{shown.length > 0 ? `${shown[0].day} → ${shown[shown.length - 1].day}` : ""}</span>
      </div>
    </div>
  );
}
