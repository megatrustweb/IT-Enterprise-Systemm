"use client";

import { LifeBuoy } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Birdie Technical Support — the support team's private inbox.
 *
 * Everything here comes from ONE WhatsApp number (+966 50 395 9778, the "birdie"
 * Evolution instance) and goes nowhere else: MegaChat, Moderation and the
 * call-center manager are all excluded server-side. See @/lib/whatsapp-support.
 */
export default function BirdieSupportPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      <section className="rounded-3xl border border-emerald-200 bg-emerald-50/80 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.09)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-emerald-900">
          <LifeBuoy className="h-3.5 w-3.5" />
          BIRDIE TECH SUPPORT
        </p>
        <h1 className="text-3xl font-black tracking-normal text-slate-950 sm:text-4xl">
          {isAr ? "الدعم الفني — بيردي" : "Birdie Technical Support"}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {isAr
            ? "محادثات الدعم الفني الواردة على الرقم السعودي المخصص (+966 50 395 9778). المحادثات دي مرئية لفريق الدعم فقط — مش بتظهر في MegaChat ولا للموديريشن ولا لمدير الكول سنتر."
            : "Technical-support conversations on the dedicated Saudi number (+966 50 395 9778). Visible to the support team only — never in MegaChat, Moderation, or to the call-center manager."}
        </p>
      </section>

      {/* Chat-only, single-line inbox. The server enforces the scope; this prop
          only tells the UI which inbox to ask for. */}
      <OmnichannelInboxWorkspace
        teamScope="birdie_support"
        defaultBrand="birdie_support"
        embedded
        enableCalling={false}
      />
    </div>
  );
}
