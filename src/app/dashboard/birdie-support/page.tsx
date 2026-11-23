"use client";

import { useEffect, useState } from "react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { SupportTeamManager } from "@/components/support-team-manager";
import { SupportCallsPanel } from "@/components/support-calls-panel";
import { OdooEmbed } from "@/components/odoo-embed";
import { useLanguage } from "@/context/LanguageContext";

/**
 * Birdie Technical Support — the support team's private workspace.
 *
 * Chats (the single-line WhatsApp inbox, +966 50 395 9778, birdie only) is the
 * only tab reachable now — the banner and the Calls/Tickets switcher buttons
 * were dropped by request. Calls and Tickets stay mounted underneath exactly as
 * before (the SIP engine is global in the dashboard shell, so a call is still
 * logged regardless), just with no button left to switch to them.
 */
export default function BirdieSupportPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<"chats" | "calls" | "tickets">("chats");
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("mc_theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* localStorage unavailable — keep default theme */
    }
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: "dark" | "light" = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("mc_theme", next);
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* Support-manager control panel (admin + manager only; hidden for agents). */}
      <SupportTeamManager />

      {/* Chats/Calls/Tickets tab switcher dropped by request — only Chats stays
          reachable, so a one-button switcher would be pointless. `tab` still
          defaults to "chats" and the Calls/Tickets panels below stay exactly as
          they were (mounted, just unreachable without their own button) — this
          only removes the banner and the switcher UI, not the panels or the
          live SIP call logging, which never depended on which tab was active. */}

      {/* Both stay mounted; we only hide the inactive one so realtime chat and
          call logging keep working regardless of the selected tab. */}
      <div className={tab === "chats" ? "" : "hidden"}>
        <OmnichannelInboxWorkspace
          teamScope="birdie_support"
          defaultBrand="birdie_support"
          embedded
          enableCalling
          theme={theme}
          onToggleTheme={toggleTheme}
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
