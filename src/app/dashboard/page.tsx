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
  Gauge,
  Headphones,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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

function MovementGauge({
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
  const needleRotation = -118 + percent * 2.36;
  const delta = value - previousValue;

  return (
    <div className="relative mt-5">
      <div className="relative mx-auto h-32 w-full max-w-[230px]">
        <div
          className="absolute inset-x-0 bottom-0 mx-auto h-28 w-56 rounded-t-full border border-white/10 shadow-[inset_0_1px_16px_rgba(255,255,255,0.08)]"
          style={{
            background: `conic-gradient(from 225deg at 50% 100%, ${color} 0deg, ${color} ${percent * 1.8}deg, rgba(51,65,85,0.55) ${percent * 1.8}deg, rgba(15,23,42,0.95) 180deg, transparent 181deg)`,
          }}
        />
        <div className="absolute inset-x-0 bottom-0 mx-auto h-20 w-40 rounded-t-full border border-slate-800 bg-slate-950/95 shadow-[0_-18px_50px_rgba(2,6,23,0.8)]" />
        <motion.div
          className="absolute bottom-[18px] left-1/2 h-[76px] w-1 origin-bottom rounded-full"
          style={{
            background: `linear-gradient(to top, ${color}, #ffffff)`,
            boxShadow: `0 0 18px ${softColor}`,
          }}
          animate={{ rotate: needleRotation }}
          transition={{ type: "spring", stiffness: 120, damping: 18 }}
        />
        <div
          className="absolute bottom-[13px] left-1/2 h-5 w-5 -translate-x-1/2 rounded-full border border-white/30 bg-slate-950"
          style={{ boxShadow: `0 0 22px ${softColor}` }}
        />
        <div className="absolute inset-x-0 bottom-7 text-center">
          <motion.p
            key={value}
            initial={{ scale: 0.82, opacity: 0.4 }}
            animate={{ scale: 1, opacity: 1 }}
            className="text-4xl font-black tracking-tight text-white drop-shadow-[0_0_18px_rgba(255,255,255,0.2)]"
          >
            {formatCount(value)}
          </motion.p>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-100">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.9)]" />
          {isAr ? "حي مباشر" : "Live"}
        </span>
        <span
          className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${
            delta > 0
              ? "border-emerald-300/25 bg-emerald-500/10 text-emerald-100"
              : delta < 0
                ? "border-rose-300/25 bg-rose-500/10 text-rose-100"
                : "border-slate-600/40 bg-slate-900/70 text-slate-300"
          }`}
        >
          {delta > 0 ? "+" : ""}
          {formatCount(delta)} {isAr ? "آخر حركة" : "last move"}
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
  const biggestCounter = Math.max(...Object.values(counters), 1);

  const movementCards: GaugeCard[] = useMemo(
    () => [
      {
        keyName: "employees",
        title: isAr ? "الموظفين" : "Employees",
        label: isAr ? "حركة ملفات الموظفين" : "Employee records",
        value: counters.employees,
        previousValue: previousCounters.employees,
        href: "/dashboard/employees",
        icon: Users,
        color: "#22d3ee",
        softColor: "rgba(34,211,238,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "departments",
        title: isAr ? "الإدارات" : "Departments",
        label: isAr ? "هيكل إداري نشط" : "Active org units",
        value: counters.departments,
        previousValue: previousCounters.departments,
        href: "/dashboard/departments",
        icon: Building2,
        color: "#a78bfa",
        softColor: "rgba(167,139,250,0.55)",
        maxHint: Math.max(8, biggestCounter),
      },
      {
        keyName: "totalAssets",
        title: isAr ? "إجمالي المخازن" : "Inventory Total",
        label: isAr ? "كل الأصول المسجلة" : "Registered assets",
        value: counters.totalAssets,
        previousValue: previousCounters.totalAssets,
        href: "/dashboard/assets",
        icon: Boxes,
        color: "#34d399",
        softColor: "rgba(52,211,153,0.55)",
        maxHint: Math.max(20, biggestCounter),
      },
      {
        keyName: "warehouseAssets",
        title: isAr ? "متاح بالمخزن" : "Warehouse Stock",
        label: isAr ? "أصول غير مسندة" : "Unassigned assets",
        value: counters.warehouseAssets,
        previousValue: previousCounters.warehouseAssets,
        href: "/dashboard/assets",
        icon: PackageCheck,
        color: "#38bdf8",
        softColor: "rgba(56,189,248,0.55)",
        maxHint: Math.max(15, biggestCounter),
      },
      {
        keyName: "basicCustodies",
        title: isAr ? "العهد الأساسية" : "Primary Custodies",
        label: isAr ? "أصول مسلمة للموظفين" : "Assigned employee assets",
        value: counters.basicCustodies,
        previousValue: previousCounters.basicCustodies,
        href: "/dashboard/assets",
        icon: ShieldCheck,
        color: "#c084fc",
        softColor: "rgba(192,132,252,0.55)",
        maxHint: Math.max(15, biggestCounter),
      },
      {
        keyName: "temporaryCustodies",
        title: isAr ? "العهد المؤقتة" : "Temporary Custodies",
        label: isAr ? "تسليمات قصيرة المدى" : "Short-term borrows",
        value: counters.temporaryCustodies,
        previousValue: previousCounters.temporaryCustodies,
        href: "/dashboard/assets",
        icon: Clock3,
        color: "#f59e0b",
        softColor: "rgba(245,158,11,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "subscriptions",
        title: isAr ? "الاشتراكات" : "Subscriptions",
        label: isAr ? "اشتراكات وبرامج نشطة" : "Software and services",
        value: counters.subscriptions,
        previousValue: previousCounters.subscriptions,
        href: "/dashboard/subscriptions",
        icon: CreditCard,
        color: "#2dd4bf",
        softColor: "rgba(45,212,191,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "invoices",
        title: isAr ? "الفواتير" : "Invoices",
        label: isAr ? "حركة الفواتير المسجلة" : "Billing movements",
        value: counters.invoices,
        previousValue: previousCounters.invoices,
        href: "/dashboard/subscriptions",
        icon: FileText,
        color: "#fb7185",
        softColor: "rgba(251,113,133,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "budget",
        title: isAr ? "البدجت" : "Budget",
        label: isAr ? "بنود وموازنات مالية" : "Budget lines",
        value: counters.budget,
        previousValue: previousCounters.budget,
        href: "/dashboard/subscriptions",
        icon: Wallet,
        color: "#a3e635",
        softColor: "rgba(163,230,53,0.5)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "tickets",
        title: isAr ? "الدعم الفني" : "IT Support",
        label: isAr ? "تذاكر وبلاغات تشغيلية" : "Tickets and requests",
        value: counters.tickets,
        previousValue: previousCounters.tickets,
        href: "/dashboard/support",
        icon: Headphones,
        color: "#fb923c",
        softColor: "rgba(251,146,60,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "monitoring",
        title: isAr ? "المراقبة الحية" : "Live Monitoring",
        label: isAr ? "أحداث وأنظمة مراقبة" : "NOC events and nodes",
        value: counters.monitoring,
        previousValue: previousCounters.monitoring,
        href: "/dashboard/monitoring",
        icon: Activity,
        color: "#4ade80",
        softColor: "rgba(74,222,128,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
      {
        keyName: "integrations",
        title: isAr ? "تكامل Taskedin" : "Taskedin Sync",
        label: isAr ? "حركات الربط والـ API" : "API sync movements",
        value: counters.integrations,
        previousValue: previousCounters.integrations,
        href: "/dashboard/taskedin-migration",
        icon: Database,
        color: "#818cf8",
        softColor: "rgba(129,140,248,0.55)",
        maxHint: Math.max(10, biggestCounter),
      },
    ],
    [biggestCounter, counters, isAr, previousCounters],
  );

  return (
    <div className="min-h-full space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      {/* Navigation Header */}
      <nav className="flex items-center justify-between rounded-2xl border border-slate-700/50 bg-slate-950/60 backdrop-blur-xl p-4">
        <div className="flex items-center gap-6">
          <Link 
            href="/dashboard" 
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 font-medium text-sm hover:bg-cyan-500/30 transition-all"
          >
            <Gauge className="h-4 w-4" />
            {isAr ? "الرئيسية" : "Dashboard"}
          </Link>
        </div>
        <div className="text-xs text-slate-400">
          {isAr ? "مركز التحكم الرئيسي" : "Main Control Center"}
        </div>
      </nav>
      <section className="relative overflow-hidden rounded-3xl border border-cyan-500/15 bg-slate-950/75 p-6 shadow-[0_0_70px_rgba(34,211,238,0.12)] backdrop-blur-2xl sm:p-8">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.06)_1px,transparent_1px)] bg-[size:34px_34px] opacity-40" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-28 left-8 h-80 w-80 rounded-full bg-violet-400/10 blur-3xl" />

        <div className="relative grid gap-8 xl:grid-cols-[1.2fr_0.8fr] xl:items-end">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.22em] text-cyan-100">
              <Gauge className="h-3.5 w-3.5" />
              {isAr ? "عدادات حركة فعلية" : "Live Motion Gauges"}
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl">
              {isAr ? "مؤشرات كل حركة داخل النظام" : "Operational Gauge Command Center"}
            </h1>
            <p className="mt-4 max-w-4xl text-sm leading-7 text-slate-200/90 sm:text-base">
              {isAr
                ? "كل عداد يتحرك من بيانات Supabase الفعلية، ويتحدث تلقائياً مع أي إضافة أو تعديل أو حذف داخل الموقع، مع مؤشر فرق آخر حركة على كل كارت."
                : "Each gauge is driven by actual Supabase records and refreshes on live inserts, updates, and deletes, with a delta indicator showing the latest movement on every card."}
            </p>
          </div>

          <div className="rounded-3xl border border-emerald-300/20 bg-emerald-500/10 p-5 backdrop-blur-xl">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.18em] text-emerald-100/80">
                  {isAr ? "المؤشر الرئيسي" : "Master Gauge"}
                </p>
                <p className="mt-2 text-4xl font-black tracking-tight text-white">
                  {formatCount(totalMovements)}
                </p>
                <p className="mt-2 text-xs text-emerald-100/80">
                  {lastSync
                    ? `${isAr ? "آخر تحديث" : "Last sync"} ${lastSync.toLocaleTimeString(isAr ? "ar-EG" : "en-US", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : isAr
                      ? "جاري المزامنة..."
                      : "Syncing..."}
                </p>
                <p className="mt-2 text-xs font-semibold text-cyan-100">
                  {totalMovements - previousTotalMovements > 0 ? "+" : ""}
                  {formatCount(totalMovements - previousTotalMovements)} {isAr ? "فرق آخر نبضة" : "last pulse delta"}
                </p>
              </div>
              <button
                type="button"
                onClick={fetchMovementCounters}
                className="rounded-2xl border border-emerald-300/30 bg-slate-950/60 p-3 text-emerald-100 transition hover:-translate-y-0.5 hover:bg-emerald-400/10"
                aria-label={isAr ? "تحديث العدادات" : "Refresh counters"}
              >
                <RefreshCw className={`h-6 w-6 ${loading ? "animate-spin" : ""}`} />
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {movementCards.map((card, index) => {
          const Icon = card.icon;

          return (
            <motion.div
              key={card.keyName}
              initial={{ opacity: 0, y: 18, rotateX: -8 }}
              animate={{ opacity: 1, y: 0, rotateX: 0 }}
              transition={{ delay: index * 0.035, duration: 0.35 }}
              className="perspective-1000"
            >
              <Link
                href={card.href}
                className="group relative block min-h-[315px] overflow-hidden rounded-3xl border border-white/10 bg-slate-950/75 p-5 shadow-[0_22px_60px_rgba(2,6,23,0.55)] backdrop-blur-2xl transition duration-300 hover:-translate-y-1 hover:rotate-[0.35deg] hover:border-cyan-300/35 hover:shadow-[0_0_40px_rgba(34,211,238,0.16)]"
              >
                <div
                  className={`pointer-events-none absolute -top-20 ${isAr ? "-left-20" : "-right-20"} h-44 w-44 rounded-full blur-3xl transition group-hover:scale-110`}
                  style={{ backgroundColor: card.softColor }}
                />
                <div className="pointer-events-none absolute inset-x-5 bottom-0 h-px bg-gradient-to-r from-transparent via-cyan-300/40 to-transparent" />

                <div className="relative flex items-start justify-between gap-4">
                  <div
                    className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                    style={{ color: card.color }}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <ArrowUpRight className="h-5 w-5 text-slate-500 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-cyan-100" />
                </div>

                <div className="relative mt-5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.22em] text-slate-500">
                    {card.label}
                  </p>
                  <h2 className="mt-3 text-xl font-bold tracking-tight text-white">
                    {card.title}
                  </h2>
                </div>

                <MovementGauge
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

      <section className="rounded-3xl border border-cyan-500/20 bg-slate-950/70 p-5 backdrop-blur-2xl">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
              {isAr ? "نبض الحركة" : "Movement Pulse"}
            </p>
            <h2 className="mt-2 text-2xl font-bold text-white">
              {isAr ? "المؤشرات تتغير مع الحركة الفعلية داخل الموقع" : "Gauges react to real platform activity"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              {isAr
                ? "أي تسجيل موظف، إضافة أصل، تسليم عهدة، تذكرة دعم، أو حركة اشتراك ستظهر مباشرة في المؤشرات بعد تحديث قاعدة البيانات."
                : "Any employee record, asset movement, custody handover, support ticket, or subscription action is reflected as soon as the database changes."}
            </p>
          </div>

          <Link
            href="/dashboard/support"
            className="group inline-flex items-center justify-center gap-3 rounded-2xl border border-emerald-300/20 bg-emerald-500/10 px-5 py-4 text-sm font-bold text-emerald-100 transition hover:-translate-y-0.5 hover:border-emerald-300/50 hover:bg-emerald-500/15"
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
