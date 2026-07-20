"use client";

import { ShieldCheck } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { ModerationManagerPanel } from "@/components/moderation-manager-panel";
import { useLanguage } from "@/context/LanguageContext";

export default function ModerationWorkspacePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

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
            ? "بيع منتجات بيردي وميليسا عبر الواتساب (بدون مكالمات). الليدز والمبيعات تُتابَع بشكل مستقل عن الكول سنتر."
            : "Sell Birdie & Melsya products over WhatsApp (no calls). Leads and sales are tracked separately from the call center."}
        </p>
      </section>

      {/* Manager-only: create/assign leads + sales report (hidden for moderators). */}
      <ModerationManagerPanel />

      {/* Chat-only inbox scoped to the moderation team; managers see everyone. */}
      <OmnichannelInboxWorkspace teamScope="moderation" defaultBrand="birdie" embedded enableCalling={false} />
    </div>
  );
}
