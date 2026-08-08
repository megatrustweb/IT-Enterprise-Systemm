"use client";

import { useLanguage } from "@/context/LanguageContext";
import { OdooEmbed } from "@/components/odoo-embed";

/**
 * Odoo — opens the full Odoo web client directly (SSO, signed in as the current
 * user). This is the system's ERP/CRM: leads, opportunities, quotations, products,
 * invoicing and reports — all in one place, no landing screen in between.
 */
export default function OdooWorkspacePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="space-y-3" dir={isAr ? "rtl" : "ltr"}>
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
        <h1 className="text-lg font-black leading-tight text-slate-950">
          {isAr ? "أودو" : "Odoo"}
        </h1>
        <p className="truncate text-xs font-semibold text-slate-500">
          {isAr
            ? "نظام أودو الكامل داخل السيستم — CRM، مبيعات، عروض، منتجات، فواتير وتقارير"
            : "The full Odoo suite inside the system — CRM, sales, quotations, products, invoicing & reports"}
        </p>
      </div>

      <OdooEmbed path="/web" title="Odoo" height="84vh" />
    </div>
  );
}
