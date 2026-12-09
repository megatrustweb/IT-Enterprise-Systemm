"use client";

import { useRouter } from "next/navigation";
import { Briefcase, MessageCircle } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type View = "whatsapp" | "calls" | "odoo";

/**
 * Lets an agent flip between their workspaces:
 *   💬 WhatsApp inbox  ⟷  🗂️ Odoo (their own CRM)
 * The Calls tab is hidden by request, on every agent page this renders on — kept
 * in `View`/`go`/`callsPath` so the calls page itself still works and stays
 * linkable from elsewhere, only the switcher button is gone.
 * `callsPath` differs per region (Sanad EGY vs Birdie KSA vs Melsya).
 *
 * With `onSelect` the switch stays on the same page (the agent desk keeps both
 * views mounted, so a call in Odoo survives a look at WhatsApp); without it each
 * view is its own route, as before.
 */
export function AgentViewSwitcher({
  current,
  callsPath = "/dashboard/call-center-egy",
  /** Birdie/Melsya sales agents only use WhatsApp here — Calls and Odoo (mine)
   * live elsewhere for them, so this switcher has nothing to switch to. */
  whatsappOnly = false,
  /** Shows the Odoo tab even when `whatsappOnly` is set (the Birdie agents on the Odoo list). */
  showOdoo = false,
  onSelect,
}: {
  current: View;
  callsPath?: string;
  whatsappOnly?: boolean;
  showOdoo?: boolean;
  onSelect?: (view: View) => void;
}) {
  const router = useRouter();
  const { language } = useLanguage();
  const isAr = language === "ar";

  function go(view: View) {
    if (view === current) return;
    if (onSelect) {
      onSelect(view);
      return;
    }
    const target =
      view === "calls"
        ? callsPath
        : view === "odoo"
          ? "/dashboard/agent-crm"
          : "/dashboard/agent-desk";
    router.push(target);
  }

  const allItems: { key: View; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "whatsapp", label: isAr ? "واتساب" : "WhatsApp", icon: MessageCircle },
    { key: "odoo", label: isAr ? "أودو (حسابي)" : "Odoo (mine)", icon: Briefcase },
  ];
  const items = whatsappOnly && !showOdoo ? allItems.filter((item) => item.key === "whatsapp") : allItems;

  if (items.length < 2) return null;

  return (
    <div className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm" dir={isAr ? "rtl" : "ltr"}>
      {items.map((item) => {
        const Icon = item.icon;
        const active = item.key === current;
        return (
          <button
            key={item.key}
            onClick={() => go(item.key)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold transition ${
              active ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            <Icon className="h-4 w-4" />
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
