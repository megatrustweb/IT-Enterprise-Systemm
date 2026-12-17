"use client";

import { useCallback, useEffect, useState } from "react";
import { Target, CheckCircle2, Clock3, Wallet, Lock } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

/**
 * The Birdie sales agent's live target counter — sits in the agent-desk top bar.
 * Three cards (target / confirmed-installed / pending) plus a commission card that
 * stays blurred until the agent hovers it. Refreshes on mount, every 60s, and the
 * instant the inbox dispatches `birdie-sale-recorded`.
 */

type Summary = {
  ok: boolean;
  target: number;
  confirmed: number;
  pending: number;
  commission: number;
  currency: string;
};

export function BirdieSalesCounter() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [s, setS] = useState<Summary | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/sales-targets/summary", { cache: "no-store" });
      const json = (await res.json()) as Summary;
      if (json?.ok) setS(json);
    } catch {
      /* keep last-known numbers on a transient failure */
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(load, 60_000);
    const onSale = () => void load();
    window.addEventListener("birdie-sale-recorded", onSale);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("birdie-sale-recorded", onSale);
    };
  }, [load]);

  const target = s?.target ?? 0;
  const confirmed = s?.confirmed ?? 0;
  const pending = s?.pending ?? 0;
  const commission = s?.commission ?? 0;
  const money = `${commission.toLocaleString(isAr ? "ar-EG" : "en-US")} ${t("﷼", "SAR")}`;

  const Card = ({
    tone,
    icon,
    label,
    value,
    sub,
  }: {
    tone: string;
    icon: React.ReactNode;
    label: string;
    value: string;
    sub: string;
  }) => (
    <div className={`flex min-w-[96px] flex-col gap-0.5 rounded-xl border bg-white px-3 py-1.5 shadow-sm ${tone}`}>
      <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
        {icon}
        {label}
      </span>
      <span className="text-lg font-extrabold leading-tight">{value}</span>
      <span className="text-[10px] text-slate-400">{sub}</span>
    </div>
  );

  return (
    <div className="flex flex-wrap items-stretch gap-2" dir={isAr ? "rtl" : "ltr"}>
      <Card
        tone="border-blue-200"
        icon={<Target className="h-3.5 w-3.5 text-blue-500" />}
        label={t("التارجت المطلوب", "Target")}
        value={String(target)}
        sub={t("هذا الشهر", "this month")}
      />
      <Card
        tone="border-emerald-200 text-emerald-600"
        icon={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
        label={t("مبيعات مؤكّدة", "Confirmed")}
        value={String(confirmed)}
        sub={t("تمّ التركيب", "installed")}
      />
      <Card
        tone="border-amber-200 text-amber-600"
        icon={<Clock3 className="h-3.5 w-3.5 text-amber-500" />}
        label={t("تحت التأكيد", "Pending")}
        value={String(pending)}
        sub={t("بانتظار التركيب", "awaiting install")}
      />
      {/* Commission — blurred until hover */}
      <div
        className="group flex min-w-[96px] cursor-default flex-col gap-0.5 overflow-hidden rounded-xl border border-violet-200 bg-gradient-to-b from-violet-50 to-white px-3 py-1.5 shadow-sm"
        title={t("قرّب الماوس لإظهار العمولة", "Hover to reveal")}
      >
        <span className="flex items-center gap-1 text-[11px] font-medium text-violet-500">
          <Wallet className="h-3.5 w-3.5" />
          {t("العمولة", "Commission")}
        </span>
        <span className="select-none text-lg font-extrabold leading-tight text-violet-700 blur-[6px] transition duration-200 group-hover:blur-0">
          {money}
        </span>
        <span className="flex items-center gap-1 text-[10px] text-violet-400 transition group-hover:opacity-0">
          <Lock className="h-2.5 w-2.5" />
          {t("قرّب الماوس", "hover")}
        </span>
      </div>
    </div>
  );
}
