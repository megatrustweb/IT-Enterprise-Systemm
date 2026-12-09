"use client";

import { useEffect, useState } from "react";
import { OmnichannelInboxWorkspace } from "@/components/omnichannel-inbox-workspace";

// 2026-11-19: the campaign monitor m_44077 gets the redesigned MegaChat workspace
// on this page (the agents' warm look, full screen, her dashboard and Snapchat
// leads in the sidebar), the same redesign as the call-center manager's page.
// Every other account that opens this page keeps it exactly as it was: no theme
// is passed, so the workspace renders its usual design for them.
const REDESIGN_USERNAME = "m_44077";

export default function OmnichannelInboxPage() {
  const [redesign, setRedesign] = useState(false);
  // Light/dark is the same per-browser choice the agents' pages keep in
  // localStorage "mc_theme".
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    try {
      const username = (localStorage.getItem("ops_matrix_username") || "").toLowerCase().trim();
      if (username !== REDESIGN_USERNAME) return;
      const saved = localStorage.getItem("mc_theme");
      if (saved === "light" || saved === "dark") setTheme(saved);
      setRedesign(true);
    } catch {
      /* localStorage unavailable: keep the page as it was */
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

  // Same component in the same place either way, so switching to the redesign
  // after mount is a re-render with new props, not a remount (no second load).
  if (!redesign) return <OmnichannelInboxWorkspace />;
  return <OmnichannelInboxWorkspace theme={theme} onToggleTheme={toggleTheme} forceRedesign />;
}
