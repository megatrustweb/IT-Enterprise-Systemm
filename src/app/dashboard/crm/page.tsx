"use client";

import Link from "next/link";
import { ArrowUpRight, Bot, Headphones, RadioTower, Sparkles } from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";

const crmPortals = [
  {
    title: "CRM Mange",
    href: "/dashboard/crm/manage",
    externalHref: null,
    description:
      "Customer pipeline, leads intake, deal stages, and CRM bridge workspace.",
    icon: Bot,
    accent: "from-cyan-400/20 via-cyan-500/10 to-slate-950/0",
    border: "border-cyan-300/30 hover:border-cyan-300/70",
    glow: "hover:shadow-[0_0_48px_rgba(34,211,238,0.24)]",
    badge: "CRM CORE",
  },
  {
    title: "Agints Follow up",
    href: "/dashboard/agent",
    externalHref: null,
    description:
      "Agent activity, KSA lead follow-up, call notes, disposition tracking, and daily performance.",
    icon: Headphones,
    accent: "from-emerald-400/20 via-emerald-500/10 to-slate-950/0",
    border: "border-emerald-300/30 hover:border-emerald-300/70",
    glow: "hover:shadow-[0_0_48px_rgba(16,185,129,0.24)]",
    badge: "AGENT OPS",
  },
  {
    title: "Call Center SIM Controlar",
    href: "/dashboard/crm/call-center-sim",
    externalHref: "https://controlar.com/en/",
    description:
      "SIM inventory, call-center lines, gateway health, and Controlar integration layer.",
    icon: RadioTower,
    accent: "from-violet-400/20 via-violet-500/10 to-slate-950/0",
    border: "border-violet-300/30 hover:border-violet-300/70",
    glow: "hover:shadow-[0_0_48px_rgba(167,139,250,0.24)]",
    badge: "SIM CONTROL",
  },
];

export default function MegatrustCrmPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(34,211,238,0.11)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.05)_1px,transparent_1px)] bg-[size:32px_32px] opacity-45" />
        <div className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-10 h-80 w-80 rounded-full bg-violet-400/10 blur-3xl" />

        <div className="relative max-w-4xl">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-cyan-100">
            <Sparkles className="h-3.5 w-3.5" />
            {isAr ? "Megatrust CRM Gateway" : "Megatrust CRM Gateway"}
          </p>
          <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
            {isAr ? "بوابة تشغيل الكول سنتر والـ CRM" : "CRM & Call Center Command Gateway"}
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
            {isAr
              ? "اختر مساحة العمل المطلوبة. كل مربع يفتح صفحة مستقلة سنربطها لاحقًا مع الأنظمة الخارجية وقواعد البيانات."
              : "Choose the required workspace. Each tile opens an independent page that will later connect to the external systems and data services."}
          </p>
        </div>
      </section>

      <section className="grid gap-5 lg:grid-cols-3">
        {crmPortals.map((portal, index) => {
          const Icon = portal.icon;

          return (
            <motion.div
              key={portal.title}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08, duration: 0.35 }}
            >
              <Link
                href={portal.href}
                className={`group relative flex min-h-[280px] flex-col overflow-hidden rounded-3xl border ${portal.border} bg-slate-950/75 p-6 shadow-[0_18px_48px_rgba(2,6,23,0.46)] backdrop-blur-2xl transition-all duration-300 hover:-translate-y-1 ${portal.glow}`}
              >
                <div className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${portal.accent}`} />
                <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[size:28px_28px] opacity-35" />

                <div className="relative flex items-start justify-between gap-4">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-4 text-cyan-100 transition duration-300 group-hover:scale-105">
                    <Icon className="h-8 w-8" />
                  </div>
                  <ArrowUpRight className="h-5 w-5 text-slate-500 transition duration-300 group-hover:translate-x-1 group-hover:-translate-y-1 group-hover:text-cyan-200" />
                </div>

                <div className="relative mt-auto">
                  <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-300/80">
                    {portal.badge}
                  </p>
                  <h2 className="text-2xl font-black tracking-tight text-white">
                    {portal.title}
                  </h2>
                  <p className="mt-3 text-sm leading-6 text-slate-300">
                    {portal.description}
                  </p>

                  {portal.externalHref && (
                    <span className="mt-5 inline-flex rounded-full border border-violet-300/25 bg-violet-500/10 px-3 py-1 text-xs text-violet-100">
                      Controlar integration ready
                    </span>
                  )}
                </div>
              </Link>
            </motion.div>
          );
        })}
      </section>

      <section className="rounded-3xl border border-white/10 bg-slate-950/55 p-5 text-sm text-slate-300 backdrop-blur-xl">
        {isAr
          ? "الخطوة التالية: هنصمم كل صفحة من الثلاثة ونربطها تدريجيًا بالأنظمة المطلوبة."
          : "Next step: we will design each of the three pages and connect them progressively to the required systems."}
      </section>
    </div>
  );
}
