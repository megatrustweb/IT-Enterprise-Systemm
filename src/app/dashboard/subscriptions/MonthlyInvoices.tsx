"use client";

import { CalendarDays, FileText, UploadCloud } from "lucide-react";
import { motion } from "framer-motion";
import {
  SubscriptionInvoice,
  SubscriptionStatus,
  subscriptionsData,
} from "./subscriptionsData";

type MonthlyInvoicesProps = {
  isRtl?: boolean;
  data?: SubscriptionInvoice[];
};

const statusStyles: Record<SubscriptionStatus, string> = {
  paid:
    "border-emerald-300/30 bg-emerald-500/10 text-emerald-200 dark:border-emerald-400/30 dark:bg-emerald-400/10",
  pending:
    "border-amber-300/30 bg-amber-500/10 text-amber-200 dark:border-amber-400/30 dark:bg-amber-400/10",
  overdue:
    "border-rose-300/30 bg-rose-500/10 text-rose-200 dark:border-rose-400/30 dark:bg-rose-400/10",
};

const categoryStyles: Record<string, string> = {
  Billing: "border-slate-300/20 bg-slate-500/10 text-slate-200",
  Cloud: "border-cyan-300/25 bg-cyan-500/10 text-cyan-200",
  Creative: "border-violet-300/25 bg-violet-500/10 text-violet-200",
  Development: "border-blue-300/25 bg-blue-500/10 text-blue-200",
  Marketing: "border-fuchsia-300/25 bg-fuchsia-500/10 text-fuchsia-200",
  Messaging: "border-emerald-300/25 bg-emerald-500/10 text-emerald-200",
  Telecom: "border-amber-300/25 bg-amber-500/10 text-amber-200",
};

const statusLabel = (status: SubscriptionStatus, isRtl: boolean) => {
  const labels = {
    paid: isRtl ? "مدفوع" : "Paid",
    pending: isRtl ? "قيد الانتظار" : "Pending",
    overdue: isRtl ? "متأخر" : "Overdue",
  };

  return labels[status];
};

const formatDate = (date: string, isRtl: boolean) =>
  new Intl.DateTimeFormat(isRtl ? "ar-EG" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(date));

export function MonthlyInvoices({
  isRtl = false,
  data = subscriptionsData,
}: MonthlyInvoicesProps) {
  const stats = {
    total: data.length,
    paid: data.filter((item) => item.status === "paid").length,
    pending: data.filter((item) => item.status === "pending").length,
    overdue: data.filter((item) => item.status === "overdue").length,
  };

  return (
    <section
      dir={isRtl ? "rtl" : "ltr"}
      className="rounded-3xl border border-slate-200/10 bg-white/70 p-4 text-slate-950 shadow-[0_24px_70px_rgba(15,23,42,0.12)] backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/75 dark:text-slate-100 sm:p-6"
    >
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-700 dark:text-cyan-200">
            <FileText className="h-3.5 w-3.5" />
            {isRtl ? "قسم الفواتير الشهرية" : "Monthly Subscriptions & Invoices"}
          </p>
          <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">
            {isRtl ? "لوحة متابعة الاشتراكات والفواتير" : "Subscription Renewal Control"}
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300">
            {isRtl
              ? "عرض سريع ومنظم لكل الاشتراكات الشهرية مع حالة الدفع وتاريخ التجديد والإجراءات."
              : "A clean operational view for monthly subscriptions, invoice status, renewal dates, and finance actions."}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            [isRtl ? "الإجمالي" : "Total", stats.total],
            [isRtl ? "مدفوع" : "Paid", stats.paid],
            [isRtl ? "معلق" : "Pending", stats.pending],
            [isRtl ? "متأخر" : "Overdue", stats.overdue],
          ].map(([label, value]) => (
            <div
              key={label}
              className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-center dark:border-slate-800 dark:bg-slate-900/70"
            >
              <p className="text-2xl font-black text-slate-950 dark:text-white">{value}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="hidden overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 lg:block">
        <div className="grid grid-cols-[1.3fr_0.8fr_0.7fr_0.8fr_1fr] bg-slate-100/80 px-5 py-3 text-xs font-bold uppercase tracking-[0.12em] text-slate-500 dark:bg-slate-900/80 dark:text-slate-400">
          <span>{isRtl ? "الخدمة" : "Service"}</span>
          <span>{isRtl ? "التصنيف" : "Category"}</span>
          <span>{isRtl ? "الحالة" : "Status"}</span>
          <span>{isRtl ? "التجديد المتوقع" : "Renewal"}</span>
          <span className={isRtl ? "text-left" : "text-right"}>{isRtl ? "الإجراءات" : "Actions"}</span>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-slate-800">
          {data.map((item, index) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index * 0.015, 0.22) }}
              className="grid grid-cols-[1.3fr_0.8fr_0.7fr_0.8fr_1fr] items-center px-5 py-4 transition hover:bg-slate-100/70 dark:hover:bg-cyan-400/[0.04]"
            >
              <div>
                <p className="font-bold text-slate-950 dark:text-white">{item.name}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">ID: {item.id}</p>
              </div>
              <span className={`w-fit rounded-full border px-3 py-1 text-xs ${categoryStyles[item.category]}`}>
                {item.category}
              </span>
              <span className={`w-fit rounded-full border px-3 py-1 text-xs font-semibold ${statusStyles[item.status]}`}>
                {statusLabel(item.status, isRtl)}
              </span>
              <span className="inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                <CalendarDays className="h-4 w-4 text-cyan-500 dark:text-cyan-300" />
                {formatDate(item.renewalDate, isRtl)}
              </span>
              <div className={`flex gap-2 ${isRtl ? "justify-start" : "justify-end"}`}>
                <button className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-cyan-400 hover:text-cyan-700 dark:border-slate-700 dark:text-slate-200 dark:hover:border-cyan-300 dark:hover:text-cyan-200">
                  {isRtl ? "عرض الفاتورة" : "View Invoice"}
                </button>
                <button className="inline-flex items-center gap-2 rounded-xl border border-cyan-300/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-100">
                  <UploadCloud className="h-3.5 w-3.5" />
                  {isRtl ? "رفع جديد" : "Upload New"}
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      <div className="grid gap-3 lg:hidden">
        {data.map((item) => (
          <article
            key={item.id}
            className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-bold text-slate-950 dark:text-white">{item.name}</h3>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{formatDate(item.renewalDate, isRtl)}</p>
              </div>
              <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${statusStyles[item.status]}`}>
                {statusLabel(item.status, isRtl)}
              </span>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className={`rounded-full border px-3 py-1 text-xs ${categoryStyles[item.category]}`}>
                {item.category}
              </span>
              <button className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                {isRtl ? "عرض الفاتورة" : "View Invoice"}
              </button>
              <button className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-700 dark:text-cyan-100">
                {isRtl ? "رفع جديد" : "Upload New"}
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
