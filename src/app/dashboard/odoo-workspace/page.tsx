"use client";

import { useState } from "react";
import { CalendarDays, KanbanSquare, ListOrdered } from "lucide-react";
import { OdooEmbed } from "@/components/odoo-embed";
import { VaultCallBar } from "@/components/vault-call-bar";
import { OdooDialer } from "@/components/odoo-dialer";

/**
 * The isolated Odoo workspace — the only page this user can open.
 *
 * It deliberately reuses nothing from the agent pages: no view switcher, no link
 * back into the call-center screens, and no nav entry. Access comes solely from
 * `call_center_agents.allowed_paths`, so adding this page changes nothing for any
 * existing user. Odoo auto-logs the user in as themselves via the signed SSO URL
 * that /api/odoo/embed-url returns.
 */
const VIEWS = [
  {
    key: "pipeline",
    label: "خط البيع",
    icon: KanbanSquare,
    // Verified present in this Odoo 17 database (ir.model.data, id 209).
    path: "/web#action=crm.crm_lead_action_pipeline",
    title: "CRM Pipeline",
  },
  {
    key: "leads",
    label: "كل الليدز",
    icon: ListOrdered,
    path: "/web#action=crm.crm_lead_all_leads", // id 206
    title: "All Leads",
  },
  {
    key: "calendar",
    label: "التقويم والمواعيد",
    icon: CalendarDays,
    path: "/web#action=calendar.action_calendar_event", // id 151
    title: "Calendar",
  },
] as const;

export default function OdooWorkspacePage() {
  const [view, setView] = useState<(typeof VIEWS)[number]["key"]>("pipeline");
  const active = VIEWS.find((v) => v.key === view) ?? VIEWS[0];

  return (
    <div className="space-y-3" dir="rtl">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <span className="me-1 text-xs font-black text-slate-500">مساحة العمل</span>
        {VIEWS.map((v) => {
          const Icon = v.icon;
          const on = v.key === view;
          return (
            <button
              key={v.key}
              type="button"
              onClick={() => setView(v.key)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-black transition ${
                on
                  ? "border-violet-300 bg-violet-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:border-violet-300 hover:text-violet-700"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {v.label}
            </button>
          );
        })}
      </div>

      <OdooDialer />

      <VaultCallBar />

      {/* Remounts on tab change so Odoo lands on the new action instead of
          keeping the hash of the previously loaded one. */}
      <OdooEmbed
        key={active.key}
        path={active.path}
        title={active.title}
        height="calc(100vh - 210px)"
        note="كل عميل بيوصل من المكالمات أو الواتساب بيظهر هنا كـ Lead على حسابك."
      />
    </div>
  );
}
