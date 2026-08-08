"use client";

import { useLanguage } from "@/context/LanguageContext";
import { OdooEmbed } from "@/components/odoo-embed";

/**
 * CRM — Odoo, embedded and auto-logged-in as the current user (SSO).
 *
 * The system's CRM is Odoo (odoo.appsanad.com). This page embeds the full Odoo
 * web client so agents work the real pipeline, quotations and products in one
 * place — signed in as themselves via /api/odoo/embed-url (no Odoo login prompt).
 */
export default function CrmManagePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="space-y-3" dir={isAr ? "rtl" : "ltr"}>
      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
        <h1 className="text-lg font-black leading-tight text-slate-950">
          {isAr ? "نظام إدارة العملاء — Odoo" : "CRM — Odoo"}
        </h1>
        <p className="truncate text-xs font-semibold text-slate-500">
          {isAr
            ? "واجهة Odoo الكاملة داخل السيستم — العملاء المحتملين، الفرص، العروض، والمنتجات"
            : "The full Odoo interface inside the system — leads, opportunities, quotations & products"}
        </p>
      </div>

      <OdooEmbed path="/web#action=crm.crm_lead_action_pipeline" title="Odoo CRM" height="82vh" />
    </div>
  );
}
