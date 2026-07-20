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

  useEffect(() => {
    const b = (localStorage.getItem("ops_matrix_brand") || "sanad").toLowerCase();
    setBrand((["sanad", "birdie", "melsya", "uae"].includes(b) ? b : "sanad") as Brand);
  }, []);

  // MegaChat inbox uses the sanad/birdie/uae scoping; Melsya rides on birdie.
  const inboxBrand = brand === "melsya" ? "birdie" : brand;

  return (
    <div className="space-y-3">
      <AgentViewSwitcher current="whatsapp" callsPath={callsPathForBrand(brand)} />
      <OmnichannelInboxWorkspace enableCalling defaultBrand={inboxBrand} />
    </div>
  );
}
