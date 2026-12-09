"use client";

import { useEffect, useState } from "react";
import { Archive } from "lucide-react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { CustomerArchiveBoard } from "@/components/customer-archive-board";
import { useLanguage } from "@/context/LanguageContext";

/**
 * /dashboard/customer-archive — Asmaa Ahmed's page (operations & specialists manager,
 * 2026-11-24). The same MegaChat redesign as Dr. Nessren's page, management-only: the
 * sidebar carries "Customer archive" and her account card, nothing from the inbox (no
 * chat filters, lead status, lines or channel chips), and the inbox is never loaded.
 * The light/dark choice is the same per-browser "mc_theme" the other MegaChat pages keep.
 */
export function CustomerArchiveWorkspace() {
  const { language } = useLanguage();
  const t = (ar: string, en: string) => (language === "ar" ? ar : en);
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    try {
      const saved = localStorage.getItem("mc_theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
    } catch {
      /* localStorage unavailable: keep the light theme */
    }
  }, []);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("mc_theme", next);
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  return (
    <OmnichannelInboxWorkspace
      enableCalling={false}
      theme={theme}
      onToggleTheme={toggleTheme}
      forceRedesign
      managementOnly
      sideNavExtras={[{ key: "archive", label: t("أرشيف العملاء", "Customer archive"), icon: Archive }]}
      activeExtra="archive"
      onSelectExtra={() => undefined}
      extraContent={<CustomerArchiveBoard />}
    />
  );
}
