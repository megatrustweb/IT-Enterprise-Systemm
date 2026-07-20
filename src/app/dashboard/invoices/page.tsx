"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FileText, Trash2, Gauge } from "lucide-react";
import { motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";
import {
  CORE_BILLING_PROVIDERS,
  getCoreBillingProviderHref,
} from "@/lib/core-billing-providers";

export default function InvoicesPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const [isAuthorized, setIsAuthorized] = useState(false);

  useEffect(() => {
    const hasSession = localStorage.getItem("ops_matrix_auth") === "true";
    if (!hasSession) {
      router.push("/login");
      return;
    }
    setIsAuthorized(true);
  }, [router]);

  if (!isAuthorized) return null;

  const textAlignClass = language === "ar" ? "text-right" : "text-left";
  const activeServices = CORE_BILLING_PROVIDERS;

  return (
    <main
      className={`min-h-screen bg-transparent ${textAlignClass} text-slate-100`}
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_10%_10%,rgba(14,165,233,0.16),transparent_35%),radial-gradient(circle_at_80%_20%,rgba(16,185,129,0.12),transparent_32%),radial-gradient(circle_at_60%_80%,rgba(244,63,94,0.12),transparent_35%)]" />

      <div className="relative mx-auto w-full max-w-[1600px] p-4 sm:p-6">
        <nav className="mb-6 flex items-center justify-between rounded-2xl border border-slate-700/50 bg-slate-950/60 p-4 backdrop-blur-xl">
          <div className="flex items-center gap-6">
            <Link
              href="/dashboard"
              className="flex items-center gap-2 rounded-lg border border-slate-600/40 px-4 py-2 text-sm font-medium text-slate-300 transition-all hover:border-slate-500/60 hover:text-white"
            >
              <Gauge className="h-4 w-4" />
              {language === "ar" ? "الرئيسية" : "Dashboard"}
            </Link>
            <Link
              href="/dashboard/invoices"
              className="flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/20 px-4 py-2 text-sm font-medium text-cyan-100 transition-all hover:bg-cyan-500/30"
            >
              <FileText className="h-4 w-4" />
              {language === "ar" ? "الفواتير والاشتراكات" : "Invoices & Subscriptions"}
            </Link>
          </div>
          <div className="text-xs text-slate-400">
            {language === "ar" ? "مركز الفواتير والاشتراكات" : "Billing & Subscriptions Center"}
          </div>
        </nav>

        <motion.header
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
          className="glass-panel mb-8 rounded-3xl p-6 sm:p-8"
        >
          <div className="mb-4">
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-400/10 px-3 py-1 text-xs text-cyan-200">
              <FileText className="h-3.5 w-3.5" />
              {language === "ar" ? "الاشتراكات والفواتير الشهرية" : "MONTHLY SUBSCRIPTIONS & INVOICES"}
            </p>
            <h1 className="mb-3 text-3xl font-bold text-white sm:text-4xl">
              {language === "ar" ? "حسابات الفواتير الأساسية" : "Core Billing Accounts"}
            </h1>
            <p className="max-w-3xl text-sm leading-7 text-slate-300">
              {language === "ar"
                ? "اضغط أي مزود لفتح مساحة الاشتراك والتجديد ورفع فواتير PDF مع جدول التكاليف."
                : "Open any provider to manage subscription, renewal, PDF invoices, and the live cost table."}
            </p>
          </div>
        </motion.header>

        <div className="mb-8 grid gap-6 md:grid-cols-2">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.1, duration: 0.45 }}
            className="glass-panel rounded-2xl border border-emerald-500/20 bg-emerald-950/20 p-6 backdrop-blur-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/20">
                  <FileText className="h-6 w-6 text-emerald-300" />
                </div>
                <div>
                  <h3 className="mb-1 text-lg font-bold text-white">
                    {language === "ar" ? "الحسابات النشطة" : "Active Accounts"}
                  </h3>
                  <p className="text-sm text-slate-400">
                    {language === "ar"
                      ? "اشتراكات شهرية وسنوية قيد التشغيل"
                      : "Active monthly and yearly subscriptions"}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-emerald-300">
                  {language === "ar" ? "مفتوح" : "Open"}
                </div>
                <div className="text-2xl font-bold text-white">{activeServices.length}</div>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.15, duration: 0.45 }}
            className="glass-panel rounded-2xl border border-rose-500/20 bg-rose-950/20 p-6 backdrop-blur-xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/20">
                  <Trash2 className="h-6 w-6 text-rose-300" />
                </div>
                <div>
                  <h3 className="mb-1 text-lg font-bold text-white">
                    {language === "ar" ? "الحسابات الملغاة" : "Cancelled Accounts"}
                  </h3>
                  <p className="text-sm text-slate-400">
                    {language === "ar"
                      ? "أرشيف الاشتراكات الملغاة أو المعطلة"
                      : "Cancelled or disabled subscriptions archive"}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-rose-300">
                  {language === "ar" ? "مفتوح" : "Open"}
                </div>
                <div className="text-2xl font-bold text-white">0</div>
              </div>
            </div>
          </motion.div>
        </div>

        <motion.section
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2, duration: 0.45 }}
          className="mb-8"
        >
          <div className="glass-panel rounded-3xl bg-slate-950/75 p-6 backdrop-blur-2xl sm:p-8">
            <div className="mb-6 flex items-center justify-between">
              <div>
                <h2 className="mb-2 text-xl font-bold text-white">
                  {language === "ar" ? "حسابات الفواتير الأساسية" : "Core Billing Accounts"}
                </h2>
                <p className="text-sm text-slate-400">
                  {language === "ar"
                    ? "اختر بطاقة خدمة نشطة لفتح مساحة عمل الفواتير الشهرية الخاصة بها."
                    : "Select an active service card to open its monthly invoice workspace."}
                </p>
              </div>
              <div className="text-sm font-bold text-cyan-300">
                {activeServices.length} {language === "ar" ? "خدمات" : "services"}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-7">
              {activeServices.map((service, index) => (
                <motion.div
                  key={service.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 + index * 0.03, duration: 0.35 }}
                  className="group"
                >
                  <Link
                    href={getCoreBillingProviderHref(service.id)}
                    className="block w-full rounded-xl border border-slate-700/50 bg-slate-900/60 p-4 backdrop-blur-xl transition-all duration-300 hover:border-cyan-400/40 hover:bg-slate-800/70 hover:drop-shadow-[0_0_15px_rgba(34,211,238,0.25)]"
                  >
                    <div className="flex flex-col items-center text-center">
                      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-slate-600/40 bg-slate-800/80 transition-all group-hover:border-cyan-400/60">
                        <span className="text-lg font-bold text-cyan-300">
                          {service.abbreviation}
                        </span>
                      </div>
                      <h3 className="mb-1 line-clamp-2 text-sm font-medium text-white">
                        {language === "ar" ? service.name_ar : service.name}
                      </h3>
                      <div className="flex items-center gap-1">
                        <div className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                        <span className="text-xs text-emerald-300">
                          {language === "ar" ? "نشط" : "Active"}
                        </span>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              ))}
            </div>
          </div>
        </motion.section>
      </div>
    </main>
  );
}
