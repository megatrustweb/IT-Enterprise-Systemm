"use client";

import { useEffect, useState } from "react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { AgentViewSwitcher } from "@/components/agent-view-switcher";
import { OdooEmbed } from "@/components/odoo-embed";
import { BirdieSalesCounter } from "@/components/birdie-sales-counter";
import { hasBirdieOdooTab } from "@/lib/birdie-odoo-agents";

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
 *
 * The Birdie agents on the Odoo list also get «أودو (حسابي)» here, on the same
 * page: Odoo is mounted the first time they open it and then only hidden, never
 * unmounted, so the Odoo phone stays registered and a call keeps going while they
 * look at WhatsApp.
 */
export default function AgentDeskPage() {
  const [brand, setBrand] = useState<Brand>("sanad");
  const [theme, setTheme] = useState<"dark" | "light">("light");
  const [odooTab, setOdooTab] = useState(false);
  const [view, setView] = useState<"whatsapp" | "odoo">("whatsapp");
  const [odooOpened, setOdooOpened] = useState(false);

  useEffect(() => {
    const b = (localStorage.getItem("ops_matrix_brand") || "sanad").toLowerCase();
    const resolved = (["sanad", "birdie", "melsya", "uae"].includes(b) ? b : "sanad") as Brand;
    setBrand(resolved);
    setOdooTab(resolved === "birdie" && hasBirdieOdooTab(localStorage.getItem("ops_matrix_username")));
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

  const selectView = (next: "whatsapp" | "calls" | "odoo") => {
    if (next === "odoo") {
      setOdooOpened(true);
      setView("odoo");
    } else if (next === "whatsapp") {
      setView("whatsapp");
    }
  };

  // MegaChat inbox uses the sanad/birdie/uae scoping; Melsya rides on birdie.
  const inboxBrand = brand === "melsya" ? "birdie" : brand;
  const isRedesigned = brand === "birdie" || brand === "melsya";
  const showingOdoo = odooTab && view === "odoo";

  return (
    <div className="space-y-3">
      {/* Top bar: workspace tabs on one side, the Birdie sales target counter on
          the other (Birdie sales agents only — the spot the counter was designed
          for in the inbox header). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AgentViewSwitcher
          current={showingOdoo ? "odoo" : "whatsapp"}
          callsPath={callsPathForBrand(brand)}
          whatsappOnly={isRedesigned}
          showOdoo={odooTab}
          onSelect={odooTab ? selectView : undefined}
        />
        {brand === "birdie" && <BirdieSalesCounter />}
      </div>
      {/* Cold-start (messaging brand-new numbers) is OFF — it soft-banned the Sanad
          number on 2026-08-01. Re-enable only on the official WhatsApp API. */}
      <div hidden={showingOdoo}>
        <OmnichannelInboxWorkspace
          enableCalling
          defaultBrand={inboxBrand}
          theme={isRedesigned ? theme : undefined}
          onToggleTheme={isRedesigned ? toggleTheme : undefined}
        />
      </div>
      {odooTab && odooOpened && (
        <div hidden={!showingOdoo}>
          <OdooEmbed
            path="/web#action=crm.crm_lead_action_pipeline"
            title="Odoo"
            height="calc(100vh - 150px)"
          />
        </div>
      )}
    </div>
  );
}
