"use client";

import { useEffect, useState } from "react";
import { KanbanSquare, Megaphone, MessagesSquare, ShieldCheck } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { ModerationManagerPanel } from "@/components/moderation-manager-panel";
import { CampaignsWorkspace } from "@/components/campaigns-workspace";
import { OdooEmbed } from "@/components/odoo-embed";
import { useLanguage } from "@/context/LanguageContext";

export default function ModerationWorkspacePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<"chats" | "pipeline" | "campaigns">("chats");
  const [isManager, setIsManager] = useState(false);
  useEffect(() => {
    const role = (localStorage.getItem("user_role") || "").toLowerCase();
    const title = (localStorage.getItem("ops_matrix_display_title") || "").toLowerCase();
    setIsManager(role === "admin" || title.includes("manager") || title.includes("مدير"));
  }, []);

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      <section className="rounded-3xl border border-violet-200 bg-violet-50/80 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-violet-900">
          <ShieldCheck className="h-3.5 w-3.5" />
          MODERATION
        </p>
        <h1 className="text-3xl font-black tracking-normal text-slate-950 sm:text-4xl">
          {isAr ? "الموديريشن" : "Moderation"}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {isAr
            ? "بيع منتجات بيردي وميليسا عبر الواتساب — الليدز والصفقات تُدار كـ pipeline كامل في أودو (فرصة ← عرض سعر ← فاتورة)."
            : "Sell Birdie & Melsya over WhatsApp — leads & deals run as a full Odoo pipeline (opportunity → quotation → invoice)."}
        </p>
      </section>

      {/* Manager-only: assign leads + report + targets (hidden for moderators). */}
      <ModerationManagerPanel />

      {/* Chats / Pipeline tabs. */}
      <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm">
        <button
          onClick={() => setTab("chats")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "chats" ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
        >
          <MessagesSquare className="h-4 w-4" />{t("المحادثات", "Chats")}
        </button>
        <button
          onClick={() => setTab("pipeline")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "pipeline" ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
        >
          <KanbanSquare className="h-4 w-4" />{t("Pipeline (أودو)", "Pipeline (Odoo)")}
        </button>
        {isManager && (
          <button
            onClick={() => setTab("campaigns")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "campaigns" ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
          >
            <Megaphone className="h-4 w-4" />{t("حملات واتساب", "WhatsApp Campaigns")}
          </button>
        )}
      </div>

      {/* WhatsApp Campaigns — manager-only; the moderation manager owns campaigns. */}
      {tab === "campaigns" && isManager && <CampaignsWorkspace />}

      {/* Chat-only inbox scoped to the moderation team; managers see everyone. */}
      <div className={tab === "chats" ? "" : "hidden"}>
        <OmnichannelInboxWorkspace teamScope="moderation" defaultBrand="birdie" embedded enableCalling={false} />
      </div>

      {/* Odoo CRM pipeline — the full sales funnel, auto-logged-in as this user. */}
      {tab === "pipeline" && (
        <OdooEmbed
          path="/web#action=crm.crm_lead_action_pipeline"
          title="Odoo CRM Pipeline"
          note={t("خط أنابيب المبيعات (Odoo CRM) — فلتر على فريق «المودريشن» لعرض صفقاتك.", "Sales pipeline (Odoo CRM) — filter by the “Moderation” team.")}
        />
      )}
    </div>
  );
}
