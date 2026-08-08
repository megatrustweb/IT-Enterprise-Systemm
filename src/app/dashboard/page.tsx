"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowUpRight,
  Boxes,
  Building2,
  Clock3,
  CreditCard,
  Database,
  FileText,
  Headphones,
  LayoutGrid,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import { supabase } from "@/lib/supabase";

type CounterKey =
  | "employees"
  | "departments"
  | "totalAssets"
  | "warehouseAssets"
  | "basicCustodies"
  | "temporaryCustodies"
  | "subscriptions"
  | "invoices"
  | "budget"
  | "tickets"
  | "monitoring"
  | "integrations";

type CounterState = Record<CounterKey, number>;

type AssetRow = {
  id: string | number;
  status: string | null;
  employee_id: string | number | null;
};

type GaugeCard = {
  keyName: CounterKey;
  title: string;
  label: string;
  value: number;
  previousValue: number;
  href: string;
  icon: typeof Users;
  color: string;
  softColor: string;
  maxHint: number;
};

const initialCounters: CounterState = {
  employees: 0,
  departments: 0,
  totalAssets: 0,
  warehouseAssets: 0,
  basicCustodies: 0,
  temporaryCustodies: 0,
  subscriptions: 0,
  invoices: 0,
  budget: 0,
  tickets: 0,
  monitoring: 0,
  integrations: 0,
};

async function safeCount(tableName: string) {
  const { count, error } = await supabase
    .from(tableName)
    .select("*", { count: "exact", head: true });

  if (error) return 0;
  return count ?? 0;
}

async function firstAvailableCount(tableNames: string[]) {
  for (const tableName of tableNames) {
    const { count, error } = await supabase
      .from(tableName)
      .select("*", { count: "exact", head: true });

    if (!error) return count ?? 0;
  }

  return 0;
}

function isCustodyAsset(asset: AssetRow) {
  const status = (asset.status || "").toLowerCase();

  return Boolean(
    asset.employee_id ||
      status.includes("عهدة") ||
      status.includes("custody") ||
      status.includes("assigned"),
  );
}

function isWarehouseAsset(asset: AssetRow) {
  const status = (asset.status || "").toLowerCase();

  return Boolean(
    !asset.employee_id &&
      (status.includes("مخزن") ||
        status.includes("warehouse") ||
        status.includes("available") ||
        status === ""),
  );
}

/**
 * A clean enterprise KPI readout: the value, a trend delta, and a slim animated
 * progress bar. Colours are set inline so the light-theme override can't flatten
 * them; structural colours use arbitrary hex to escape it too.
 */
function StatReadout({
  value,
  previousValue,
  maxHint,
  color,
  softColor,
  formatCount,
  isAr,
}: {
  value: number;
  previousValue: number;
  maxHint: number;
  color: string;
  softColor: string;
  formatCount: (value: number) => string;
  isAr: boolean;
}) {
  const maxValue = Math.max(maxHint, value, previousValue, 1);
  const percent = Math.min(100, Math.round((value / maxValue) * 100));
  const delta = value - previousValue;

  return (
    <div className="mt-4">
      <div className="flex items-end justify-between gap-3">
        <motion.p
          key={value}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-[42px] font-black leading-none tracking-tight text-[#0f172a]"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {formatCount(value)}
        </motion.p>
        <span
          className={`mb-1 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${
            delta > 0
              ? "bg-emerald-50 text-emerald-700"
              : delta < 0
                ? "bg-rose-50 text-rose-700"
                : "bg-slate-100 text-slate-500"
          }`}
        >
          {delta > 0 ? <TrendingUp className="h-3 w-3" /> : delta < 0 ? <TrendingDown className="h-3 w-3" /> : null}
          {delta > 0 ? "+" : ""}
          {formatCount(delta)}
        </span>
      </div>

      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#eef2f7]">
        <motion.div
          className="h-full rounded-full"
          style={{ background: color, boxShadow: `0 0 10px ${softColor}` }}
          initial={{ width: 0 }}
          animate={{ width: `${percent}%` }}
          transition={{ type: "spring", stiffness: 70, damping: 20 }}
        />
      </div>

      <div className="mt-2.5 flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#64748b]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full" style={{ background: color, boxShadow: `0 0 8px ${softColor}` }} />
          {isAr ? "مباشر" : "Live"}
        </span>
        <span className="font-semibold text-[#94a3b8]" style={{ fontVariantNumeric: "tabular-nums" }}>
          {isAr ? `آخر حركة ${delta > 0 ? "+" : ""}${formatCount(delta)}` : `${percent}% of peak`}
        </span>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const [counters, setCounters] = useState<CounterState>(initialCounters);
  const [previousCounters, setPreviousCounters] = useState<CounterState>(initialCounters);
  const [loading, setLoading] = useState(true);
  const [lastSync, setLastSync] = useState<Date | null>(null);

  const numberFormatter = useMemo(
    () => new Intl.NumberFormat(isAr ? "ar-EG" : "en-US"),
    [isAr],
  );

  const formatCount = useCallback(
    (value: number) => numberFormatter.format(value),
    [numberFormatter],
  );

  const fetchMovementCounters = useCallback(async () => {
    setLoading(true);

    const [
      employees,
      departments,
      temporaryCustodies,
      subscriptions,
      invoices,
      budget,
      tickets,
      monitoring,
      integrations,
      assetsResult,
    ] = await Promise.all([
      safeCount("employees"),
      safeCount("departments"),
      firstAvailableCount(["temporary_custodies", "temp_custodies"]),
      firstAvailableCount(["subscriptions", "company_subscriptions"]),
      firstAvailableCount(["invoices", "billing_invoices", "subscription_invoices"]),
      firstAvailableCount(["budget", "budgets", "finance_budget"]),
      firstAvailableCount(["it_tickets", "tickets", "support"]),
      firstAvailableCount(["monitoring_events", "monitoring_nodes", "systems"]),
      firstAvailableCount(["taskedin_integrations", "api_integrations", "sync_targets"]),
      supabase.from("assets").select("id, status, employee_id"),
    ]);

    const assets = assetsResult.error ? [] : ((assetsResult.data || []) as AssetRow[]);
    const nextCounters: CounterState = {
      employees,
      departments,
      totalAssets: assets.length,
      warehouseAssets: assets.filter(isWarehouseAsset).length,
      basicCustodies: assets.filter(isCustodyAsset).length,
      temporaryCustodies,
      subscriptions,
      invoices,
      budget,
      tickets,
      monitoring,
      integrations,
    };

    setCounters((currentCounters) => {
      setPreviousCounters(currentCounters);
      return nextCounters;
    });
    setLastSync(new Date());
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchMovementCounters();

    const channel = supabase
      .channel("dashboard-live-movement-gauges")
      .on("postgres_changes", { event: "*", schema: "public", table: "employees" }, fetchMovementCounters)
      .on("postgres_changes", { event: "*", schema: "public", table: "departments" }, fetchMovementCounters)
      .on("postgres_changes", { event: "*", schema: "public", table: "assets" }, fetchMovementCounters)
      .on("postgres_changes", { event: "*", schema: "public", table: "subscriptions" }, fetchMovementCounters)
      .subscribe();

    const fallbackRefresh = window.setInterval(fetchMovementCounters, 45000);

    return () => {
      window.clearInterval(fallbackRefresh);
      supabase.removeChannel(channel);
    };
  }, [fetchMovementCounters]);

  const totalMovements = Object.values(counters).reduce((total, value) => total + value, 0);
  const previousTotalMovements = Object.values(previousCounters).reduce((total, value) => total + value, 0);
  const pulseDelta = totalMovements - previousTotalMovements;
  const biggestCounter = Math.max(...Object.values(counters), 1);

  const movementCards: GaugeCard[] = useMemo(
    () => [
      { keyName: "employees", title: isAr ? "الموظفين" : "Employees", label: isAr ? "حركة ملفات الموظفين" : "Employee records", value: counters.employees, previousValue: previousCounters.employees, href: "/dashboard/employees", icon: Users, color: "#0ea5e9", softColor: "rgba(14,165,233,0.35)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "departments", title: isAr ? "الإدارات" : "Departments", label: isAr ? "هيكل إداري نشط" : "Active org units", value: counters.departments, previousValue: previousCounters.departments, href: "/dashboard/departments", icon: Building2, color: "#8b5cf6", softColor: "rgba(139,92,246,0.35)", maxHint: Math.max(8, biggestCounter) },
      { keyName: "totalAssets", title: isAr ? "إجمالي المخازن" : "Inventory Total", label: isAr ? "كل الأصول المسجلة" : "Registered assets", value: counters.totalAssets, previousValue: previousCounters.totalAssets, href: "/dashboard/assets", icon: Boxes, color: "#10b981", softColor: "rgba(16,185,129,0.35)", maxHint: Math.max(20, biggestCounter) },
      { keyName: "warehouseAssets", title: isAr ? "متاح بالمخزن" : "Warehouse Stock", label: isAr ? "أصول غير مسندة" : "Unassigned assets", value: counters.warehouseAssets, previousValue: previousCounters.warehouseAssets, href: "/dashboard/assets", icon: PackageCheck, color: "#0284c7", softColor: "rgba(2,132,199,0.35)", maxHint: Math.max(15, biggestCounter) },
      { keyName: "basicCustodies", title: isAr ? "العهد الأساسية" : "Primary Custodies", label: isAr ? "أصول مسلمة للموظفين" : "Assigned employee assets", value: counters.basicCustodies, previousValue: previousCounters.basicCustodies, href: "/dashboard/assets", icon: ShieldCheck, color: "#a855f7", softColor: "rgba(168,85,247,0.35)", maxHint: Math.max(15, biggestCounter) },
      { keyName: "temporaryCustodies", title: isAr ? "العهد المؤقتة" : "Temporary Custodies", label: isAr ? "تسليمات قصيرة المدى" : "Short-term borrows", value: counters.temporaryCustodies, previousValue: previousCounters.temporaryCustodies, href: "/dashboard/assets", icon: Clock3, color: "#f59e0b", softColor: "rgba(245,158,11,0.35)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "subscriptions", title: isAr ? "الاشتراكات" : "Subscriptions", label: isAr ? "اشتراكات وبرامج نشطة" : "Software and services", value: counters.subscriptions, previousValue: previousCounters.subscriptions, href: "/dashboard/subscriptions", icon: CreditCard, color: "#14b8a6", softColor: "rgba(20,184,166,0.35)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "invoices", title: isAr ? "الفواتير" : "Invoices", label: isAr ? "حركة الفواتير المسجلة" : "Billing movements", value: counters.invoices, previousValue: previousCounters.invoices, href: "/dashboard/subscriptions", icon: FileText, color: "#f43f5e", softColor: "rgba(244,63,94,0.35)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "budget", title: isAr ? "البدجت" : "Budget", label: isAr ? "بنود وموازنات مالية" : "Budget lines", value: counters.budget, previousValue: previousCounters.budget, href: "/dashboard/subscriptions", icon: Wallet, color: "#65a30d", softColor: "rgba(101,163,13,0.3)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "tickets", title: isAr ? "الدعم الفني" : "IT Support", label: isAr ? "تذاكر وبلاغات تشغيلية" : "Tickets and requests", value: counters.tickets, previousValue: previousCounters.tickets, href: "/dashboard/support", icon: Headphones, color: "#ea580c", softColor: "rgba(234,88,12,0.35)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "monitoring", title: isAr ? "المراقبة الحية" : "Live Monitoring", label: isAr ? "أحداث وأنظمة مراقبة" : "NOC events and nodes", value: counters.monitoring, previousValue: previousCounters.monitoring, href: "/dashboard/monitoring", icon: Activity, color: "#22c55e", softColor: "rgba(34,197,94,0.35)", maxHint: Math.max(10, biggestCounter) },
      { keyName: "integrations", title: isAr ? "تكامل Taskedin" : "Taskedin Sync", label: isAr ? "حركات الربط والـ API" : "API sync movements", value: counters.integrations, previousValue: previousCounters.integrations, href: "/dashboard/taskedin-migration", icon: Database, color: "#6366f1", softColor: "rgba(99,102,241,0.35)", maxHint: Math.max(10, biggestCounter) },
    ],
    [biggestCounter, counters, isAr, previousCounters],
  );

  return (
    <div className="min-h-full space-y-6" dir={isAr ? "rtl" : "ltr"}>
      {/* Hero / overview */}
      <section className="overflow-hidden rounded-3xl border border-[#e6ecf5] bg-[#ffffff] shadow-[0_1px_2px_rgba(15,23,42,0.04),0_20px_45px_-28px_rgba(15,23,42,0.25)]">
        <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1.4fr_1fr] lg:items-center">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#475569]">
              <LayoutGrid className="h-3.5 w-3.5 text-[#0ea5e9]" />
              {isAr ? "نظرة تشغيلية لحظية" : "Live Operations Overview"}
            </p>
            <h1 className="text-[28px] font-black leading-tight tracking-tight text-[#0f172a] sm:text-4xl">
              {isAr ? "مركز القيادة التشغيلي" : "Operations Command Center"}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-[#64748b]">
              {isAr
                ? "كل مؤشر مرتبط ببيانات فعلية ويتحدّث لحظياً مع أي إضافة أو تعديل أو حذف — مع فرق آخر حركة على كل بطاقة."
                : "Every metric is wired to live data and updates instantly on inserts, updates, and deletes — with the latest delta on each card."}
            </p>
          </div>

          {/* Master summary */}
          <div className="rounded-2xl border border-[#e6ecf5] bg-gradient-to-br from-[#f8fbff] to-[#eef4fb] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#64748b]">
                  {isAr ? "إجمالي السجلات" : "Total records"}
                </p>
                <p className="mt-2 text-5xl font-black tracking-tight text-[#0f172a]" style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatCount(totalMovements)}
                </p>
              </div>
              <button
                type="button"
                onClick={fetchMovementCounters}
                className="rounded-xl border border-[#e2e8f0] bg-white p-2.5 text-[#0ea5e9] shadow-sm transition hover:-translate-y-0.5 hover:border-[#0ea5e9]/40"
                aria-label={isAr ? "تحديث" : "Refresh"}
              >
                <RefreshCw className={`h-5 w-5 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px]">
              <span
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 font-bold ${
                  pulseDelta > 0 ? "bg-emerald-50 text-emerald-700" : pulseDelta < 0 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-500"
                }`}
              >
                {pulseDelta > 0 ? <TrendingUp className="h-3.5 w-3.5" /> : pulseDelta < 0 ? <TrendingDown className="h-3.5 w-3.5" /> : null}
                {pulseDelta > 0 ? "+" : ""}
                {formatCount(pulseDelta)} {isAr ? "آخر نبضة" : "last pulse"}
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#64748b]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                {lastSync
                  ? `${isAr ? "آخر تحديث" : "Synced"} ${lastSync.toLocaleTimeString(isAr ? "ar-EG" : "en-US", { hour: "2-digit", minute: "2-digit" })}`
                  : isAr
                    ? "جاري المزامنة..."
                    : "Syncing..."}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* KPI grid */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {movementCards.map((card, index) => {
          const Icon = card.icon;
          return (
            <motion.div
              key={card.keyName}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.03, duration: 0.3 }}
            >
              <Link
                href={card.href}
                className="group block h-full rounded-2xl border border-[#e6ecf5] bg-[#ffffff] p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_16px_32px_-24px_rgba(15,23,42,0.28)] transition duration-200 hover:-translate-y-0.5 hover:border-[#cbd5e1] hover:shadow-[0_1px_2px_rgba(15,23,42,0.05),0_24px_44px_-24px_rgba(15,23,42,0.35)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${card.color}14`, color: card.color }}
                  >
                    <Icon className="h-[22px] w-[22px]" />
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-[#cbd5e1] transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#0ea5e9]" />
                </div>

                <div className="mt-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#94a3b8]">{card.label}</p>
                  <h2 className="mt-1 text-[15px] font-bold text-[#1e293b]">{card.title}</h2>
                </div>

                <StatReadout
                  value={card.value}
                  previousValue={card.previousValue}
                  maxHint={card.maxHint}
                  color={card.color}
                  softColor={card.softColor}
                  formatCount={formatCount}
                  isAr={isAr}
                />
              </Link>
            </motion.div>
          );
        })}
      </section>

      {/* Footer CTA */}
      <section className="overflow-hidden rounded-3xl border border-[#e6ecf5] bg-[#ffffff] p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_20px_45px_-28px_rgba(15,23,42,0.25)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#0ea5e9]">
              {isAr ? "نبض الحركة" : "Movement Pulse"}
            </p>
            <h2 className="mt-2 text-xl font-black text-[#0f172a]">
              {isAr ? "المؤشرات تتغيّر مع الحركة الفعلية داخل النظام" : "Metrics react to real platform activity"}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#64748b]">
              {isAr
                ? "أي تسجيل موظف، إضافة أصل، تسليم عهدة، تذكرة دعم، أو حركة اشتراك تظهر مباشرة في المؤشرات فور تحديث قاعدة البيانات."
                : "Any employee record, asset movement, custody handover, support ticket, or subscription action is reflected the moment the database changes."}
            </p>
          </div>

          <Link
            href="/dashboard/support"
            className="group inline-flex shrink-0 items-center justify-center gap-2.5 rounded-xl bg-[#0ea5e9] px-5 py-3.5 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(14,165,233,0.7)] transition hover:-translate-y-0.5 hover:bg-[#0284c7]"
          >
            <Headphones className="h-5 w-5" />
            {isAr ? "افتح مركز الدعم والاتصال" : "Open Support & Calling Hub"}
            <ArrowUpRight className="h-4 w-4 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
