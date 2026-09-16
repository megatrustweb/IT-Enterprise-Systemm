"use client";

import { useState } from "react";
import { LifeBuoy, MessagesSquare, PhoneCall, Ticket } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { SupportTeamManager } from "@/components/support-team-manager";
import { SupportCallsPanel } from "@/components/support-calls-panel";
import { OdooEmbed } from "@/components/odoo-embed";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Birdie Technical Support — the support team's private workspace.
 *
 * Two tabs, both available to EVERY support agent (not just the manager):
 *   • Chats — the single-line WhatsApp inbox (+966 50 395 9778, birdie only).
 *   • Calls — a softphone dialer + today's call log (Saudi support calls).
 * The SIP engine itself is mounted globally in the dashboard shell, so both
 * tabs stay live at once (an incoming call is still logged while on Chats).
 */
export default function BirdieSupportPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<"chats" | "calls" | "tickets">("chats");

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      <section className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <LifeBuoy className="h-4.5 w-4.5" />
        </span>
        <div className="min-w-0">
          <h1 className="text-lg font-black leading-tight text-slate-950">
            {isAr ? "الدعم الفني — بيردي" : "Birdie Technical Support"}
          </h1>
          <p className="truncate text-xs font-semibold text-slate-500">
            {isAr ? "الرقم السعودي المخصص +966 50 395 9778 — مرئي لفريق الدعم فقط" : "Dedicated Saudi number +966 50 395 9778 — support team only"}
          </p>
        </div>
      </section>

      {/* Support-manager control panel (admin + manager only; hidden for agents). */}
      <SupportTeamManager />

      {/* Chats / Calls tabs — visible to every support agent. */}
      <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm">
        <button
          onClick={() => setTab("chats")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "chats" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
        >
          <MessagesSquare className="h-4 w-4" />{t("المحادثات", "Chats")}
        </button>
        <button
          onClick={() => setTab("calls")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "calls" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
        >
          <PhoneCall className="h-4 w-4" />{t("المكالمات", "Calls")}
        </button>
        <button
          onClick={() => setTab("tickets")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "tickets" ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
        >
          <Ticket className="h-4 w-4" />{t("التذاكر", "Tickets")}
        </button>
      </div>

      {/* Both stay mounted; we only hide the inactive one so realtime chat and
          call logging keep working regardless of the selected tab. */}
      <div className={tab === "chats" ? "" : "hidden"}>
        <OmnichannelInboxWorkspace
          teamScope="birdie_support"
          defaultBrand="birdie_support"
          embedded
          enableCalling
        />
      </div>
      <div className={tab === "calls" ? "" : "hidden"}>
        <SupportCallsPanel />
      </div>

      {/* Tickets — the Odoo Help Desk, auto-logged-in as this support agent. */}
      {tab === "tickets" && (
        <OdooEmbed
          path="/web#action=helpdesk_mgmt.helpdesk_ticket_action"
          title="Odoo Help Desk"
          note={t("نظام تذاكر الدعم الفني (Odoo) — كل عميل بتاريخه الكامل", "After-sales Help Desk (Odoo) — every customer with full history")}
        />
      )}
    </div>
  );
}
