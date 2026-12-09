"use client";

import { useEffect, useState } from "react";
import { OdooEmbed } from "@/components/odoo-embed";
import { AgentViewSwitcher } from "@/components/agent-view-switcher";

type Brand = "sanad" | "birdie" | "melsya" | "uae";

/** The Calls page for each product/brand (matches agent-desk). */
function callsPathForBrand(brand: Brand): string {
  if (brand === "melsya") return "/dashboard/call-center-melsya";
  if (brand === "birdie" || brand === "uae") return "/dashboard/call-center-ksa";
  return "/dashboard/call-center-egy";
}

/**
 * Agent CRM workspace — the agent's OWN Odoo, embedded and auto-logged-in via SSO
 * (/api/odoo/embed-url resolves their email → their Odoo user). Every number they
 * call or chat is already logged here as a lead against their account.
 */
export default function AgentCrmPage() {
  const [brand, setBrand] = useState<Brand>("sanad");

  useEffect(() => {
    const b = (localStorage.getItem("ops_matrix_brand") || "sanad").toLowerCase();
    setBrand((["sanad", "birdie", "melsya", "uae"].includes(b) ? b : "sanad") as Brand);
  }, []);

  return (
    <div className="space-y-3">
      <AgentViewSwitcher
        current="odoo"
        callsPath={callsPathForBrand(brand)}
        whatsappOnly={brand === "birdie" || brand === "melsya"}
      />
      <OdooEmbed
        path="/web#action=crm.crm_lead_all_leads"
        title="My CRM"
        note="كل رقم بتكلّمه أو بتراسله بيتسجّل هنا تلقائيًا كـ Lead على حسابك في أودو."
      />
    </div>
  );
}
