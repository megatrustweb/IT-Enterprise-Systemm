"use client";

import Link from "next/link";
import { ArrowLeft, Bot, Layers3 } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

export default function CrmManagePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      <section className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(34,211,238,0.12)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.04)_1px,transparent_1px)] bg-[size:32px_32px] opacity-40" />
        <div className="relative">
          <Link
            href="/dashboard/crm"
            className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {isAr ? "رجوع" : "Back"}
          </Link>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-cyan-100">
            <Bot className="h-3.5 w-3.5" />
            CRM CORE
          </p>
          <h1 className="text-3xl font-black text-white sm:text-5xl">CRM Mange</h1>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
            {isAr
              ? "مساحة جاهزة لتصميم إدارة العملاء والفرص وربطها بالسيستم الخارجي."
              : "A ready workspace for customer, lead, and opportunity management integrations."}
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-white/10 bg-slate-950/60 p-8 text-center backdrop-blur-xl">
        <Layers3 className="mx-auto h-10 w-10 text-cyan-300" />
        <h2 className="mt-4 text-2xl font-black text-white">
          {isAr ? "سيتم تصميم هذه الصفحة في الخطوة التالية" : "This page will be designed next"}
        </h2>
      </section>
    </div>
  );
}
