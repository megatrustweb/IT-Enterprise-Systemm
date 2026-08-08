"use client";

import { useEffect, useState } from "react";

/**
 * Watches the server build stamp (/api/version). After a deploy the server
 * process restarts with a new stamp; any tab left open from before the deploy
 * is running stale JS (which shows up as "Failed to find Server Action" and
 * half-broken screens). Instead of the user silently getting a broken page,
 * we surface a clear one-tap "update available" button that reloads with the
 * fresh build. Non-disruptive: it never reloads on its own mid-work.
 */
export function VersionWatcher() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    let initialBoot: number | null = null;
    let stopped = false;

    async function check() {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const boot = Number((await res.json())?.boot);
        if (!boot) return;
        if (initialBoot === null) initialBoot = boot;
        else if (boot !== initialBoot) setUpdateReady(true);
      } catch {
        /* offline / transient — ignore */
      }
    }

    void check();
    const id = window.setInterval(() => {
      if (!stopped && !updateReady) void check();
    }, 60_000);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [updateReady]);

  if (!updateReady) return null;

  return (
    <button
      onClick={() => window.location.reload()}
      dir="rtl"
      style={{ position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", zIndex: 99999 }}
      className="inline-flex items-center gap-2 rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-black text-white shadow-[0_10px_30px_rgba(16,185,129,0.5)] transition hover:bg-emerald-700"
    >
      🔄 نسخة جديدة متاحة — اضغط للتحديث
    </button>
  );
}
