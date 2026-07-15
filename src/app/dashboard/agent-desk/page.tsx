"use client";

import { useEffect, useState } from "react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";
import { AgentViewSwitcher } from "@/components/agent-view-switcher";

type Brand = "sanad" | "birdie" | "uae";

/**
 * Agent workspace — scoped MegaChat inbox + click-to-call. Brand-aware:
 * a KSA/UAE agent's Calls switch goes to /dashboard/call-center-ksa, an
 * Egypt agent's to /dashboard/call-center-egy.
 */
export default function AgentDeskPage() {
  const [brand, setBrand] = useState<Brand>("sanad");

  useEffect(() => {
    const b = (localStorage.getItem("ops_matrix_brand") || "sanad").toLowerCase();
    setBrand((["sanad", "birdie", "uae"].includes(b) ? b : "sanad") as Brand);
  }, []);

  const callsPath = brand === "sanad" ? "/dashboard/call-center-egy" : "/dashboard/call-center-ksa";

  return (
    <div className="space-y-3">
      <AgentViewSwitcher current="whatsapp" callsPath={callsPath} />
      <OmnichannelInboxWorkspace enableCalling defaultBrand={brand} />
    </div>
  );
}
