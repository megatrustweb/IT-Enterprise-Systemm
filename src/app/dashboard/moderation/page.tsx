"use client";

import { useEffect, useState } from "react";
import { Megaphone, MessagesSquare } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { ModerationManagerPanel } from "@/components/moderation-manager-panel";
import { CampaignsWorkspace } from "@/components/campaigns-workspace";
import { useLanguage } from "@/context/LanguageContext";

export default function ModerationWorkspacePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<"chats" | "campaigns">("chats");
  const [isManager, setIsManager] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("light");
  useEffect(() => {
    const role = (localStorage.getItem("user_role") || "").toLowerCase();
    const title = (localStorage.getItem("ops_matrix_display_title") || "").toLowerCase();
    setIsManager(role === "admin" || title.includes("manager") || title.includes("مدير"));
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
      {/* Manager-only: assign leads + report + targets (hidden for moderators). */}
      <ModerationManagerPanel />

      {/* Chats / Campaigns tabs. */}
      <div className="inline-flex items-center gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm">
        <button
          onClick={() => setTab("chats")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-black transition ${tab === "chats" ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
        >
          <MessagesSquare className="h-4 w-4" />{t("المحادثات", "Chats")}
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

      {/* Chat-only inbox scoped to the moderation team; managers see everyone.
          theme/onToggleTheme turns on the same warm MegaChat redesign the
          call-center agent desk and Technical Support already use. */}
      <div className={tab === "chats" ? "" : "hidden"}>
        <OmnichannelInboxWorkspace
          teamScope="moderation"
          defaultBrand="birdie"
          embedded
          enableCalling={false}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      </div>
    </div>
  );
}
