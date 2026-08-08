"use client";

import { useRouter } from "next/navigation";
import { Briefcase, MessageCircle, PhoneCall } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type View = "whatsapp" | "calls" | "odoo";

/**
 * Lets an agent flip between their workspaces:
 *   💬 WhatsApp inbox  ⟷  📞 Calls (call-center)  ⟷  🗂️ Odoo (their own CRM)
 * `callsPath` differs per region (Sanad EGY vs Birdie KSA vs Melsya).
 */
export function AgentViewSwitcher({
  current,
  callsPath = "/dashboard/call-center-egy",
}: {
  current: View;
  callsPath?: string;
}) {
  const router = useRouter();
  const { language } = useLanguage();
  const isAr = language === "ar";

  function go(view: View) {
    if (view === current) return;
    const target =
      view === "calls"
        ? callsPath
        : view === "odoo"
          ? "/dashboard/agent-crm"
          : "/dashboard/agent-desk";
    router.push(target);
  }

  const items: { key: View; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: "whatsapp", label: isAr ? "واتساب" : "WhatsApp", icon: MessageCircle },
    { key: "calls", label: isAr ? "المكالمات" : "Calls", icon: PhoneCall },
    { key: "odoo", label: isAr ? "أودو (حسابي)" : "Odoo (mine)", icon: Briefcase },
  ];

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
