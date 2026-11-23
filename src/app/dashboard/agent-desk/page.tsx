"use client";

import { useEffect, useState } from "react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { AgentViewSwitcher } from "@/components/agent-view-switcher";

type Brand = "sanad" | "birdie" | "melsya" | "uae";

/** The Calls page for each product/brand. */
function callsPathForBrand(brand: Brand): string {
  if (brand === "melsya") return "/dashboard/call-center-melsya";
  if (brand === "birdie" || brand === "uae") return "/dashboard/call-center-ksa";
  return "/dashboard/call-center-egy";
}

/**
 * Agent workspace — scoped MegaChat inbox + click-to-call. Brand-aware:
 * the Calls switch goes to the agent's own product page (Sanad/Birdie/Melsya).
 */
export default function AgentDeskPage() {
  const [brand, setBrand] = useState<Brand>("sanad");
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    const b = (localStorage.getItem("ops_matrix_brand") || "sanad").toLowerCase();
    setBrand((["sanad", "birdie", "melsya", "uae"].includes(b) ? b : "sanad") as Brand);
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

  // MegaChat inbox uses the sanad/birdie/uae scoping; Melsya rides on birdie.
  const inboxBrand = brand === "melsya" ? "birdie" : brand;
  const isRedesigned = brand === "birdie" || brand === "melsya";

  return (
    <div className="space-y-3">
      <AgentViewSwitcher
        current="whatsapp"
        callsPath={callsPathForBrand(brand)}
        whatsappOnly={isRedesigned}
      />
      {/* Cold-start (messaging brand-new numbers) is OFF — it soft-banned the Sanad
          number on 2026-08-01. Re-enable only on the official WhatsApp API. */}
      <OmnichannelInboxWorkspace
        enableCalling
        defaultBrand={inboxBrand}
        theme={isRedesigned ? theme : undefined}
        onToggleTheme={isRedesigned ? toggleTheme : undefined}
      />
    </div>
  );
}
