"use client";

import { useEffect, useRef } from "react";

/**
 * Silently reload a tab once a new deploy has shipped, but only at a moment
 * the agent won't feel it. A straight "new version — reloading" banner still
 * yanks the page out from under whoever is mid-send; the goal here is that
 * nobody ever has to be told to refresh.
 *
 * Every deploy today left every tab opened before it stuck replaying actions
 * against a server that no longer recognizes them ("Failed to find Server
 * Action") — this is the fix: each tab notices on its own and reloads itself
 * the next time it is safe to.
 */
const POLL_MS = 60_000;
const SAFETY_CHECK_MS = 15_000;
const IDLE_RELOAD_MS = 3 * 60_000; // reload after 3 minutes of no input, even if never backgrounded

export function BuildWatcher() {
  const myBuildId = useRef<string | null>(null);
  const staleSince = useRef<number | null>(null);
  const lastActivity = useRef<number>(Date.now());

  useEffect(() => {
    const markActivity = () => {
      lastActivity.current = Date.now();
    };
    window.addEventListener("mousemove", markActivity);
    window.addEventListener("keydown", markActivity);
    window.addEventListener("click", markActivity);
    window.addEventListener("scroll", markActivity);

    async function check() {
      try {
        const r = await fetch("/api/app-version", { cache: "no-store" });
        const j = await r.json();
        const id = String(j?.buildId || "");
        if (!id) return;
        if (!myBuildId.current) {
          myBuildId.current = id;
          return;
        }
        if (id !== myBuildId.current) {
          if (!staleSince.current) staleSince.current = Date.now();
        } else {
          staleSince.current = null;
        }
      } catch {
        // A failed check just tries again next interval — never reload on a guess.
      }
    }

    function reloadIfSafe() {
      if (!staleSince.current) return;
      const idleFor = Date.now() - lastActivity.current;
      if (document.visibilityState === "hidden" || idleFor > IDLE_RELOAD_MS) {
        window.location.reload();
      }
    }

    check();
    const pollId = setInterval(check, POLL_MS);
    const safetyId = setInterval(reloadIfSafe, SAFETY_CHECK_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") reloadIfSafe();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(pollId);
      clearInterval(safetyId);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("mousemove", markActivity);
      window.removeEventListener("keydown", markActivity);
      window.removeEventListener("click", markActivity);
      window.removeEventListener("scroll", markActivity);
    };
  }, []);

  return null;
}
