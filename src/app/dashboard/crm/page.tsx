"use client";

import { useState } from "react";
import {
  BadgeDollarSign,
  CalendarClock,
  Globe,
  Phone,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
  Users,
} from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";

type Lead = {
  name: string;
  city: string;
  priority: "high" | "medium";
  interest: string;
  phone: string;
  tone: string;
};

const revenueTrend = [
  { month: "Jan", value: 48 },
  { month: "Feb", value: 62 },
  { month: "Mar", value: 56 },
  { month: "Apr", value: 74 },
  { month: "May", value: 81 },
  { month: "Jun", value: 92 },
];

const leadSources = [
  { source: "Snapchat Ads", value: 32, color: "bg-cyan-400" },
  { source: "TikTok Business", value: 22, color: "bg-violet-400" },
  { source: "Google Shopping", value: 19, color: "bg-emerald-400" },
  { source: "Direct Call-in", value: 10, color: "bg-amber-400" },
];

export default function MegatrustCrmPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const [lastDialed, setLastDialed] = useState<string | null>(null);

  const leads: Lead[] = [
    {
      name: "Fahad Al-Otaibi",
      city: "Riyadh",
      priority: "high",
      interest: "4K Dual Dash Cam",
      phone: "+966 50 884 2190",
      tone: "border-amber-300/35 bg-amber-500/10",
    },
    {
      name: "Yasser Al-Ghamdi",
      city: "Jeddah",
      priority: "medium",
      interest: "WiFi app software upgrade support",
      phone: "+966 55 410 8821",
      tone: "border-cyan-300/35 bg-cyan-500/10",
    },
    {
      name: "Abdulrahman Inizi",
      city: "Dammam",
      priority: "high",
      interest: "Corporate fleet bulk order",
      phone: "+966 53 770 9104",
      tone: "border-emerald-300/35 bg-emerald-500/10",
    },
  ];

  const callLead = (lead: Lead) => {
    setLastDialed(`${lead.name} | ${lead.phone}`);
    console.log("[Megatrust CRM] WebRTC call shell:", lead.phone);
  };

  return (
    <div className="space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(34,211,238,0.11)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.05)_1px,transparent_1px)] bg-[size:32px_32px] opacity-45" />
        <div className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-10 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl" />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-cyan-100">
              <Globe className="h-3.5 w-3.5" />
              {isAr ? "Megatrust CRM | سوق السعودية" : "Megatrust CRM | KSA Market"}
            </p>
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
              {isAr ? "مركز مبيعات ودعم Birdie Dash Cam" : "Birdie Dash Cam Sales & Support Command"}
            </h1>
            <p className="mt-4 max-w-4xl text-sm leading-7 text-slate-300">
              {isAr
                ? "لوحة Call Center وCRM لإدارة العملاء المحتملين، المكالمات، مبيعات بيردي داش كام، والدعم الفني داخل المملكة العربية السعودية."
                : "A call center and CRM cockpit for KSA leads, live queues, Birdie Dash Cam revenue, and technical support operations."}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-300/25 bg-amber-500/10 px-5 py-4">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-amber-100/80">
              {isAr ? "بوابة الاتصال السعودية" : "KSA Toll-Free Gateway"}
            </p>
            <p className="mt-2 text-2xl font-black text-white">9200-BIRDIE</p>
            <p className="mt-1 text-xs text-amber-100/80">
              {lastDialed
                ? `${isAr ? "آخر اتصال" : "Last call"}: ${lastDialed}`
                : isAr
                  ? "جاهز لاستقبال وتوجيه المكالمات"
                  : "Ready for queue routing and WebRTC handoff"}
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        {[
          {
            title: isAr ? "طابور مكالمات السعودية" : "Live KSA Queue",
            value: "12",
            caption: isAr ? "مكالمات نشطة أو قيد الانتظار" : "active or waiting cloud calls",
            icon: Phone,
            color: "text-amber-200",
            border: "border-amber-300/25",
          },
          {
            title: isAr ? "مبيعات Birdie Dash Cam" : "Birdie Dash Cam Sales",
            value: "SAR 306,886",
            caption: isAr ? "+10% هذا الشهر" : "+10% this month",
            icon: BadgeDollarSign,
            color: "text-emerald-200",
            border: "border-emerald-300/25",
          },
          {
            title: isAr ? "عملاء محتملون جدد" : "Leads Created",
            value: "47",
            caption: isAr ? "من الرياض وجدة" : "new buyers from Riyadh and Jeddah",
            icon: Users,
            color: "text-cyan-200",
            border: "border-cyan-300/25",
          },
        ].map((metric, index) => {
          const Icon = metric.icon;

          return (
            <motion.div
              key={metric.title}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.06 }}
              className={`relative overflow-hidden rounded-3xl border ${metric.border} bg-slate-900/60 p-5 shadow-[0_18px_48px_rgba(2,6,23,0.42)] backdrop-blur-md`}
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.18em] text-slate-500">
                    {metric.title}
                  </p>
                  <p className="mt-4 text-4xl font-black tracking-tight text-white">
                    {metric.value}
                  </p>
                  <p className="mt-2 text-sm text-slate-300">{metric.caption}</p>
                </div>
                <div className={`rounded-2xl border border-white/10 bg-white/[0.04] p-3 ${metric.color}`}>
                  <Icon className="h-6 w-6" />
                </div>
              </div>
            </motion.div>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[0.58fr_0.42fr]">
        <div className="rounded-3xl border border-slate-800 bg-slate-950/75 p-5 backdrop-blur-2xl">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                {isAr ? "مصادر العملاء والتحليلات" : "Lead Sources & Trends"}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-white">
                {isAr ? "أداء حملات Birdie هذا الشهر" : "Birdie Campaign Performance This Month"}
              </h2>
            </div>
            <TrendingUp className="h-6 w-6 text-emerald-200" />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <h3 className="font-semibold text-white">
                {isAr ? "العملاء حسب المصدر" : "Leads By Source"}
              </h3>
              {leadSources.map((item) => (
                <div key={item.source}>
                  <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
                    <span>{item.source}</span>
                    <span className="font-mono">{item.value}%</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-800">
                    <motion.div
                      className={`h-full rounded-full ${item.color} shadow-[0_0_14px_rgba(34,211,238,0.18)]`}
                      initial={{ width: 0 }}
                      animate={{ width: `${item.value}%` }}
                      transition={{ duration: 0.7 }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <h3 className="mb-5 font-semibold text-white">
                {isAr ? "اتجاه الإيرادات خلال 6 أشهر" : "6-Month Revenue Trend"}
              </h3>
              <div className="flex h-48 items-end gap-3">
                {revenueTrend.map((item, index) => (
                  <div key={item.month} className="flex flex-1 flex-col items-center gap-2">
                    <motion.div
                      className="w-full rounded-t-2xl bg-gradient-to-t from-emerald-500 to-cyan-300 shadow-[0_0_18px_rgba(16,185,129,0.22)]"
                      initial={{ height: 0 }}
                      animate={{ height: `${item.value}%` }}
                      transition={{ delay: index * 0.05, duration: 0.6 }}
                    />
                    <span className="font-mono text-[10px] text-slate-400">{item.month}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-3xl border border-slate-800 bg-slate-950/75 p-5 backdrop-blur-2xl">
          <div className="mb-5">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-amber-300">
              {isAr ? "مركز الاتصال النشط" : "Active Contact Cells"}
            </p>
            <h2 className="mt-2 text-2xl font-bold text-white">
              {isAr ? "عملاء السعودية النشطون" : "Active KSA Leads"}
            </h2>
          </div>

          <div className="space-y-3">
            {leads.map((lead, index) => (
              <motion.div
                key={lead.phone}
                initial={{ opacity: 0, x: isAr ? 20 : -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.07 }}
                className={`rounded-3xl border ${lead.tone} p-4`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="font-bold text-white">
                      {lead.name} <span className="text-slate-400">({lead.city})</span>
                    </p>
                    <p className="mt-2 text-sm text-slate-300">{lead.interest}</p>
                    <span
                      className={`mt-3 inline-flex rounded-full border px-3 py-1 text-xs ${
                        lead.priority === "high"
                          ? "border-amber-300/35 bg-amber-500/10 text-amber-100"
                          : "border-cyan-300/35 bg-cyan-500/10 text-cyan-100"
                      }`}
                    >
                      {lead.priority === "high"
                        ? isAr
                          ? "أولوية عالية"
                          : "High Priority"
                        : isAr
                          ? "أولوية متوسطة"
                          : "Medium Priority"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => callLead(lead)}
                    className="inline-flex shrink-0 items-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-100 transition hover:-translate-y-0.5 hover:bg-emerald-500/20"
                  >
                    <Phone className="h-4 w-4" />
                    {isAr ? "اتصال" : "Call"}
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        {[
          {
            label: isAr ? "معدل إغلاق المبيعات" : "Sales Close Rate",
            value: "68%",
            icon: ShoppingCart,
            color: "from-emerald-400 to-cyan-300",
          },
          {
            label: isAr ? "طلبات الدعم الفني" : "Support SLA Compliance",
            value: "92%",
            icon: ShieldAlert,
            color: "from-cyan-400 to-violet-300",
          },
          {
            label: isAr ? "استجابة طابور السعودية" : "KSA Queue Response",
            value: "01:42",
            icon: CalendarClock,
            color: "from-amber-300 to-orange-400",
          },
        ].map((item) => {
          const Icon = item.icon;

          return (
            <div key={item.label} className="rounded-3xl border border-slate-800 bg-slate-900/60 p-5 backdrop-blur-md">
              <div className="mb-4 flex items-center justify-between">
                <p className="font-semibold text-white">{item.label}</p>
                <Icon className="h-5 w-5 text-cyan-200" />
              </div>
              <p className="text-3xl font-black text-white">{item.value}</p>
              <div className="mt-4 h-2 rounded-full bg-slate-800">
                <div className={`h-full w-3/4 rounded-full bg-gradient-to-r ${item.color}`} />
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
