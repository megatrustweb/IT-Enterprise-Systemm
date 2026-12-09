"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, BarChart3, CalendarClock, History } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { SupportCallsPanel } from "@/components/support-calls-panel";
import { OdooEmbed } from "@/components/odoo-embed";
import { useLanguage } from "@/context/LanguageContext";
import { STATUS, STATUS_ORDER, StatusPill, RenewalTag, useSupportCases, usePresence, type CaseStatus } from "@/components/support/support-ui";
import { SupportCaseBar } from "@/components/support/support-case-bar";
import { SupportCustomerHistory } from "@/components/support/support-customer-history";
import { SupportManagerDashboard } from "@/components/support/support-manager-dashboard";
import { SupportTransfersReport } from "@/components/support/support-transfers-report";
import { SupportRenewals } from "@/components/support/support-renewals";
import { SupportPresenceBar } from "@/components/support/support-presence-bar";

/**
 * Birdie Technical Support — the support team's private workspace.
 *
 * Chats (the single-line WhatsApp inbox, +966 50 395 9778, birdie only) is the
 * only tab reachable now — the banner and the Calls/Tickets switcher buttons
 * were dropped by request. Calls and Tickets stay mounted underneath exactly as
 * before (the SIP engine is global in the dashboard shell, so a call is still
 * logged regardless), just with no button left to switch to them.
 *
 * MC-SUP-01 (Nov 2026): every chat is a CASE with a lifecycle (In Progress, No Answer,
 * Maintenance, Escalated, Solved) shown as the sidebar tabs and the bar above the chat;
 * breaks + online presence feed the distribution; the manager gets his dashboard, the
 * transfer report and renewals control as sidebar workspaces.
 */
export default function BirdieSupportPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<"chats" | "calls" | "tickets">("chats");
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [statusTab, setStatusTab] = useState<string | null>(null);
  const [extra, setExtra] = useState<string | null>(null);
  const [historyPhone, setHistoryPhone] = useState<string | null | undefined>(undefined);
  const { feed, byPhone, refresh } = useSupportCases();
  usePresence();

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

  const manager = Boolean(feed?.me.manager);
  const statusNav = useMemo(
    () => ({
      title: t("حالة الشات", "Chat status"),
      items: STATUS_ORDER.map((s) => ({
        key: s,
        label: s === "solved" ? t(`${STATUS[s].ar} (آخر يومين)`, `${STATUS[s].en} (last 2 days)`) : t(STATUS[s].ar, STATUS[s].en),
        dot: STATUS[s].dot,
        count: feed?.counts?.[s] ?? 0,
      })),
      active: statusTab,
      onSelect: (k: string | null) => setStatusTab(k),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [feed, statusTab, isAr],
  );
  const sideNavExtras = [
    ...(manager ? [{ key: "support-dashboard", label: t("لوحة المدير", "Manager dashboard"), icon: BarChart3 }] : []),
    ...(manager ? [{ key: "transfers", label: t("تقرير التحويلات", "Transfers report"), icon: ArrowLeftRight }] : []),
    { key: "renewals", label: t("التجديدات", "Renewals"), icon: CalendarClock },
    { key: "history", label: t("سجل عميل", "Customer history"), icon: History },
  ];

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* The support-manager panel that sat here moved into the manager's dashboard
          (MC-SUP-01): "New agent" and the recordings live there now. */}

      {/* Me: online / on break, and who else is on — the distribution reads this. */}
      <SupportPresenceBar feed={feed} refresh={refresh} />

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
          statusNav={statusNav}
          phoneFilter={statusTab ? (phone) => byPhone.get(phone)?.status === (statusTab as CaseStatus) : undefined}
          rowBadge={(phone) => {
            const c = byPhone.get(phone);
            return c && c.status !== "in_progress" ? <StatusPill status={c.status} small /> : null;
          }}
          rowLine={(phone) => {
            const ren = feed?.renewals?.[phone];
            return ren ? (
              <p className="mt-0.5 flex min-w-0">
                <RenewalTag info={ren} small />
              </p>
            ) : null;
          }}
          threadTop={(phone, conv) => (
            <SupportCaseBar
              phone={phone}
              name={conv.customer_name ?? null}
              feed={feed}
              supportCase={byPhone.get(phone)}
              refresh={refresh}
              onHistory={(p) => setHistoryPhone(p)}
            />
          )}
          hideLegacyResolve
          sideNavExtras={sideNavExtras}
          activeExtra={extra}
          onSelectExtra={(k) => {
            if (k === "history") {
              setHistoryPhone(null);
              return;
            }
            setExtra(k);
          }}
          extraContent={
            extra === "support-dashboard" ? (
              <SupportManagerDashboard feed={feed} refreshFeed={refresh} onOpenHistory={(p) => setHistoryPhone(p)} />
            ) : extra === "transfers" ? (
              <SupportTransfersReport onOpenHistory={(p) => setHistoryPhone(p)} />
            ) : extra === "renewals" ? (
              <SupportRenewals feed={feed} onOpenHistory={(p) => setHistoryPhone(p)} />
            ) : null
          }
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

      {historyPhone !== undefined && (
        <div className="mc-redesign" data-mc-theme={theme}>
          <SupportCustomerHistory phone={historyPhone} onClose={() => setHistoryPhone(undefined)} />
        </div>
      )}
    </div>
  );
}
