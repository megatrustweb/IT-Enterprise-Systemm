"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import type { LiveEvent, LiveResponse, LiveSnapshot } from "@/lib/live-dashboard-types";
import { BRAND_COLOR, SOURCE_INFO, brandName, createScene, sourceName, type LiveLang, type SceneApi } from "@/components/live-dashboard-scene";
import { useLanguage } from "@/context/LanguageContext";

/**
 * The Live Dashboard: every message in MegaChat, as it happens, flying from the customer
 * through its line and MegaChat to the agent, and the reply flying back.
 *
 * Real data only. The feed is /api/call-center/live (one shared cache on the server, see
 * lib/live-dashboard.ts); this screen asks every few seconds and plays what arrived. On a quiet
 * day there is little to see, so "إعادة آخر ساعة" replays the last hour at speed.
 *
 * three.js is loaded at run time from /vendor/three-0.160.0, so the app gains no dependency
 * and the page costs nothing to anyone who never opens it.
 */

const VENDOR = "/vendor/three-0.160.0/";
const POLL_MS = 4_000;
const HIDDEN_POLL_MS = 30_000;
const SNAPSHOT_EVERY_MS = 30_000;
const HISTORY_KEEP_MS = 60 * 60_000;
const FEED_MAX = 5;

type FeedItem = { id: number; time: string; color: string; html: string };
type Status = "loading" | "ready" | "nogl" | "denied" | "error";

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
/** A wait: m:ss under an hour, then hours and minutes ("5س 14د" / "5h 14m") so a long wait reads as long. */
const dur = (s: number, lang: LiveLang) =>
  s < 3600
    ? mmss(s)
    : lang === "en"
      ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
      : `${Math.floor(s / 3600)}س ${Math.floor((s % 3600) / 60)}د`;

// Team and line names come from the server in Arabic; in English they are named here by id.
const TEAM_EN: Record<string, string> = {
  call_center: "Call center",
  birdie_support: "Birdie support",
  moderation: "Moderation",
  campaign_monitor: "Campaign monitoring",
  other: "Other teams",
};
const LINE_EN: Record<string, string> = {
  birdie_sa: "Birdie official",
  birdie_respond: "Birdie Respond",
  birdie_support_2: "Tech support",
  melsya_sa: "Melsya official",
  melsya_2: "Melsya",
  mismon: "Mismon",
  iboria: "Iboria",
};
function localize(snap: LiveSnapshot, lang: LiveLang): LiveSnapshot {
  if (lang !== "en") return snap;
  return {
    ...snap,
    teams: snap.teams.map((tm) => ({ ...tm, name: TEAM_EN[tm.id] || tm.name })),
    lines: snap.lines.map((l) => ({ ...l, label: LINE_EN[l.key] || l.label })),
  };
}
/** A CSS custom property for the colour an element draws with. */
const cssVar = (color: string) => ({ "--c": color }) as unknown as CSSProperties;

async function loadThree() {
  const load = (file: string): Promise<any> => import(/* webpackIgnore: true */ `${VENDOR}${file}`);
  const [THREE, controls, css2d] = await Promise.all([
    load("three.module.min.js"),
    load("OrbitControls.js"),
    load("CSS2DRenderer.js"),
  ]);
  return { THREE, OrbitControls: controls.OrbitControls, CSS2DRenderer: css2d.CSS2DRenderer, CSS2DObject: css2d.CSS2DObject };
}

export function LiveDashboard() {
  const { language } = useLanguage();
  const lang: LiveLang = language === "ar" ? "ar" : "en";
  const t = (ar: string, en: string) => (lang === "en" ? en : ar);
  const langRef = useRef(lang);
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const sparkRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<SceneApi | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [problem, setProblem] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [mode, setMode] = useState<"live" | "replay">("live");
  const [replaySpeed, setReplaySpeed] = useState(30);
  const [replayAt, setReplayAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(true);
  const [cam, setCam] = useState<"front" | "top" | "follow">("front");
  const [brandOn, setBrandOn] = useState<Record<string, boolean>>({});
  const [agentOpen, setAgentOpen] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [historyCount, setHistoryCount] = useState(0);

  const historyRef = useRef<LiveEvent[]>([]);
  const cursorRef = useRef<string | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const modeRef = useRef(mode);
  const playingRef = useRef(playing);
  const heldRef = useRef<LiveEvent[]>([]);
  const snapRef = useRef<LiveSnapshot | null>(null);
  const warmRef = useRef<LiveEvent[]>([]);
  const feedSeq = useRef(0);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  const pushFeed = useCallback((color: string, html: string) => {
    feedSeq.current += 1;
    const item = { id: feedSeq.current, time: clock(new Date()), color, html };
    setFeed((list) => [item, ...list].slice(0, FEED_MAX));
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timersRef.current.delete(t);
      fn();
    }, ms);
    timersRef.current.add(t);
  }, []);

  /** Play a batch of live events across the next few seconds, in the order they happened. */
  const playBatch = useCallback(
    (events: LiveEvent[], spreadMs: number) => {
      if (!events.length) return;
      const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      const t0 = Date.parse(sorted[0].at);
      const span = Math.max(1, Date.parse(sorted[sorted.length - 1].at) - t0);
      sorted.forEach((e, i) => {
        const share = sorted.length === 1 ? 0 : (Date.parse(e.at) - t0) / span;
        const delay = Math.min(spreadMs, Math.max(i * 120, share * spreadMs));
        later(() => sceneRef.current?.spawn(e), delay);
      });
    },
    [later],
  );

  // ---------- the stage ----------
  useEffect(() => {
    let cancelled = false;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) setPlaying(false);
    loadThree()
      .then(({ THREE, OrbitControls, CSS2DRenderer, CSS2DObject }) => {
        if (cancelled || !stageRef.current) return;
        try {
          sceneRef.current = createScene(
            stageRef.current,
            THREE,
            OrbitControls,
            CSS2DRenderer,
            CSS2DObject,
            { onAgentClick: (u) => setAgentOpen(u), onFeed: pushFeed },
            reduceMotion,
            lang,
          );
          // The feed may have answered before three.js finished loading (or the language changed).
          if (snapRef.current) sceneRef.current.setSnapshot(localize(snapRef.current, lang));
          if (warmRef.current.length) playBatch(warmRef.current.splice(0), 5_000);
        } catch {
          setStatus("nogl");
        }
      })
      .catch(() => {
        if (!cancelled) setStatus("nogl");
      });
    const onResize = () => sceneRef.current?.resize();
    window.addEventListener("resize", onResize);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (ro && stageRef.current) ro.observe(stageRef.current);
    const timers = timersRef.current;
    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
      for (const t of timers) clearTimeout(t);
      timers.clear();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [pushFeed, playBatch, lang]);

  // ---------- the feed ----------
  useEffect(() => {
    let stopped = false;
    let lastSnapshot = 0;
    let first = true;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const tick = async () => {
      if (stopped) return;
      const wantSnap = Date.now() - lastSnapshot >= SNAPSHOT_EVERY_MS;
      const params = new URLSearchParams();
      if (cursorRef.current) params.set("cursor", cursorRef.current);
      if (wantSnap) params.set("snapshot", "1");
      try {
        const res = await fetch(`/api/call-center/live?${params}`, { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as (LiveResponse & { messageAr?: string; messageEn?: string }) | null;
        if (res.status === 401 || res.status === 403) {
          setStatus("denied");
          setProblem(
            langRef.current === "en"
              ? json?.messageEn || "This page is for the owner and call-center managers only"
              : json?.messageAr || "الصفحة دي للمالك ومديري الكول سنتر بس",
          );
          return;
        }
        if (!res.ok || !json?.ok) throw new Error(json?.messageAr || `HTTP ${res.status}`);
        setProblem(null);
        if (json.snapshot) {
          lastSnapshot = Date.now();
          snapRef.current = json.snapshot;
          setSnapshot(json.snapshot);
          sceneRef.current?.setSnapshot(localize(json.snapshot, langRef.current));
        }
        // A cursor from a server that has since restarted comes back as the whole last hour:
        // keep it as history, but do not replay an hour of flights as if it just happened.
        const sentBoot = cursorRef.current?.split(":")[0];
        const reset = !first && sentBoot && sentBoot !== json.cursor.split(":")[0];
        cursorRef.current = json.cursor;
        const cutoff = Date.now() - HISTORY_KEEP_MS;
        const merged = reset ? json.events : [...historyRef.current, ...json.events];
        historyRef.current = merged.filter((e) => Date.parse(e.at) >= cutoff);
        setHistoryCount(historyRef.current.length);
        if (first) {
          first = false;
          setStatus("ready");
          // A few of the latest, so the first seconds show the system working.
          if (sceneRef.current) playBatch(json.events.slice(-6), 5_000);
          else warmRef.current = json.events.slice(-6);
        } else if (!reset && modeRef.current === "live") {
          if (playingRef.current && !document.hidden) playBatch(json.events, POLL_MS * 0.9);
          else heldRef.current.push(...json.events);
        }
      } catch (err) {
        setProblem(langRef.current === "en" ? "The feed paused for a moment, retrying on its own" : "البث وقف لحظة — بنحاول تاني لوحدنا");
        if (first) setStatus("error");
        console.warn("[live-dashboard] feed failed:", err instanceof Error ? err.message : err);
      } finally {
        if (!stopped) timer = setTimeout(tick, document.hidden ? HIDDEN_POLL_MS : POLL_MS);
      }
    };
    void tick();
    const onVisible = () => {
      if (!document.hidden && timer) {
        clearTimeout(timer);
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [playBatch]);

  // ---------- pause / resume ----------
  useEffect(() => {
    sceneRef.current?.setPlaying(playing);
    if (playing && heldRef.current.length && modeRef.current === "live") {
      const held = heldRef.current.splice(0).slice(-25);
      playBatch(held, 3_000);
    }
  }, [playing, playBatch]);

  // ---------- replay the last hour ----------
  useEffect(() => {
    if (mode !== "replay") return;
    const events = [...historyRef.current].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    if (!events.length) {
      setMode("live");
      return;
    }
    let virtual = Date.parse(events[0].at) - 1_000;
    const end = Date.parse(events[events.length - 1].at);
    let index = 0;
    let lastReal = performance.now();
    let lastShown = 0;
    let raf = 0;
    const step = (t: number) => {
      const dt = t - lastReal;
      lastReal = t;
      if (playingRef.current) virtual += dt * replaySpeed;
      while (index < events.length && Date.parse(events[index].at) <= virtual) {
        sceneRef.current?.spawn(events[index]);
        index += 1;
      }
      if (t - lastShown > 250) {
        lastShown = t;
        setReplayAt(virtual);
      }
      if (index >= events.length && virtual >= end) {
        setReplayAt(null);
        setMode("live");
        return;
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [mode, replaySpeed]);

  // ---------- small things ----------
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    sceneRef.current?.setCamera(cam);
  }, [cam]);
  useEffect(() => {
    if (!snapshot) return;
    setBrandOn((prev) => {
      const next = { ...prev };
      for (const l of snapshot.lines) {
        const b = BRAND_COLOR[l.brand] ? l.brand : "other";
        if (next[b] === undefined) next[b] = true;
      }
      return next;
    });
  }, [snapshot]);
  useEffect(() => {
    sceneRef.current?.focusAgent(agentOpen);
  }, [agentOpen]);

  // Sparkline: newest minute at the right, where an Arabic reader starts.
  useEffect(() => {
    const c = sparkRef.current;
    if (!c || !snapshot) return;
    const g = c.getContext("2d");
    if (!g) return;
    const w = c.width;
    const h = c.height;
    const padY = 10;
    g.clearRect(0, 0, w, h);
    const ins = snapshot.kpis.perMinuteIn;
    const outs = snapshot.kpis.perMinuteOut;
    const max = Math.max(4, ...ins, ...outs);
    g.strokeStyle = "rgba(150,172,255,0.10)";
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = padY + ((h - padY * 2) * i) / 4;
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    const series = (arr: number[], color: string, fill: string | null) => {
      const pts = arr.map((v, i) => [(i / (arr.length - 1)) * w, h - padY - (v / max) * (h - padY * 2)] as [number, number]);
      if (fill) {
        g.beginPath();
        g.moveTo(pts[0][0], h);
        pts.forEach(([x, y]) => g.lineTo(x, y));
        g.lineTo(pts[pts.length - 1][0], h);
        g.closePath();
        g.fillStyle = fill;
        g.fill();
      }
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.strokeStyle = color;
      g.lineWidth = 2.5;
      g.stroke();
      const [ex, ey] = pts[pts.length - 1];
      g.beginPath();
      g.arc(ex, ey, 4, 0, Math.PI * 2);
      g.fillStyle = color;
      g.fill();
    };
    series(ins, "#9CCBFF", "rgba(61,165,255,0.12)");
    series(outs, "#BFFBE0", null);
  }, [snapshot]);

  const toggleBrand = (b: string) => {
    const on = !(brandOn[b] !== false);
    setBrandOn((prev) => ({ ...prev, [b]: on }));
    sceneRef.current?.setBrandOn(b, on);
  };
  const fullscreen = () => {
    const el = wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void el.requestFullscreen?.().catch(() => {});
  };

  const view = useMemo(() => (snapshot ? localize(snapshot, lang) : null), [snapshot, lang]);
  const brands = useMemo(
    () => [...new Set((view?.lines || []).map((l) => (BRAND_COLOR[l.brand] ? l.brand : "other")))],
    [view],
  );
  const lineLabel = useMemo(() => new Map((view?.lines || []).map((l) => [l.key, l.label])), [view]);
  const panelAgent = useMemo(() => {
    if (!agentOpen || !view) return null;
    for (const tm of view.teams) {
      const a = tm.agents.find((x) => x.username === agentOpen);
      if (a) return { ...a, team: tm.name };
    }
    return null;
  }, [agentOpen, view]);
  const k = snapshot?.kpis;
  const brandMax = Math.max(1, ...Object.values(k?.brandDay || {}));

  return (
    <div ref={wrapRef} className="lvd" dir={lang === "ar" ? "rtl" : "ltr"} data-lang={lang}>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500;600&family=IBM+Plex+Sans+Arabic:wght@400;500;600&family=Readex+Pro:wght@500;600;700&display=swap"
      />
      <style>{CSS}</style>
      <div ref={stageRef} className="lvd-stage" aria-label={t("عرض ثلاثي الأبعاد لحركة الرسايل في MegaChat", "3D view of messages moving through MegaChat")} />

      <header className="lvd-hud lvd-top">
        <div className="lvd-mark">
          <span className="lvd-logo" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0B1020" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 11.5a8.4 8.4 0 0 1-9 8.3 8.7 8.7 0 0 1-3.9-.9L3 20l1.3-3.9A8.4 8.4 0 0 1 12 3.2a8.4 8.4 0 0 1 9 8.3z" />
            </svg>
          </span>
          <div className="lvd-h1" role="heading" aria-level={1}>
            MegaChat <span>· {t("البث المباشر", "Live")}</span>
          </div>
          {mode === "replay" ? (
            <span className="lvd-live replay">{t("إعادة", "Replay")} · {replayAt ? clock(new Date(replayAt)) : "--:--"}</span>
          ) : (
            <span className={`lvd-live${playing ? "" : " paused"}`}>{playing ? "LIVE" : t("متوقف", "Paused")}</span>
          )}
          <time className="lvd-clock">{clock(now)}</time>
        </div>
        <div className="lvd-chips" role="group" aria-label={t("البراندات", "Brands")}>
          {brands.map((b) => (
            <button
              key={b}
              type="button"
              className="lvd-chip"
              style={cssVar(BRAND_COLOR[b])}
              aria-pressed={brandOn[b] !== false}
              onClick={() => toggleBrand(b)}
            >
              <i />
              {brandName(b, lang)}
            </button>
          ))}
        </div>
        <div className="lvd-controls">
          <button type="button" className="lvd-btn" aria-expanded={showHelp} onClick={() => setShowHelp((v) => !v)}>
            {t("؟ إزاي تقرا الشاشة", "? How to read this")}
          </button>
          <button type="button" className="lvd-btn" onClick={() => setPlaying((v) => !v)} aria-label={playing ? t("إيقاف مؤقت", "Pause") : t("تشغيل", "Play")}>
            {playing ? t("❚❚ إيقاف", "❚❚ Pause") : t("▶ تشغيل", "▶ Play")}
          </button>
          <div className="lvd-seg" role="group" aria-label={t("العرض", "View")}>
            <button type="button" aria-pressed={mode === "live"} onClick={() => setMode("live")}>
              {t("مباشر", "Live")}
            </button>
            <button
              type="button"
              aria-pressed={mode === "replay"}
              disabled={!historyCount}
              title={historyCount ? t(`${historyCount} حدث في آخر ساعة`, `${historyCount} events in the last hour`) : t("لسه مفيش أحداث", "No events yet")}
              onClick={() => setMode("replay")}
            >
              {t("إعادة آخر ساعة", "Replay last hour")}
            </button>
          </div>
          {mode === "replay" && (
            <div className="lvd-seg" role="group" aria-label={t("سرعة الإعادة", "Replay speed")}>
              {[10, 30, 60].map((s) => (
                <button key={s} type="button" aria-pressed={replaySpeed === s} onClick={() => setReplaySpeed(s)}>
                  {s}×
                </button>
              ))}
            </div>
          )}
          <div className="lvd-seg" role="group" aria-label={t("الكاميرا", "Camera")}>
            {(
              [
                ["front", t("ثابت", "Fixed")],
                ["top", t("من فوق", "Top")],
                ["follow", t("تابع رسالة", "Follow a message")],
              ] as const
            ).map(([key, text]) => (
              <button key={key} type="button" aria-pressed={cam === key} onClick={() => setCam(key)}>
                {text}
              </button>
            ))}
          </div>
          <button type="button" className="lvd-btn" onClick={fullscreen} aria-label={t("ملء الشاشة", "Full screen")}>
            ⛶
          </button>
        </div>
      </header>

      {showHelp && (
        <div className="lvd-hud lvd-note">
          {t(
            "الرسالة بتطلع من العميل بلون البراند. لو العميل جاي من إعلان، اسم المنصة (فيسبوك، إنستجرام، سناب شات) بيطير جنبها. بتعدّي من الخط، تدخل MegaChat، ولو العميل مالوش موظف بتستنى في المدار لحد ما يتوزع. بعدين تدخل من باب الفريق لحد الموظف. الرد بيرجع بالأخضر الفاتح. تحت اسم كل موظف: الرقم الرمادي محادثاته في آخر ٢٤ ساعة، والأصفر اللي مستنيين رد منه. دوس على أي موظف تشوف محادثاته. على يوم هادي، «إعادة آخر ساعة» بتعرض الساعة اللي فاتت بسرعة.",
            "A message leaves the customer in its brand colour. If the customer came from an ad, the platform name (Facebook, Instagram, Snapchat) flies alongside it. It passes through its line into MegaChat; if the customer has no agent yet, it waits in the orbit until assigned, then goes through the team door to the agent. The reply flies back in light green. Under each agent, the grey number is their conversations in the last 24 hours and the yellow one is how many are waiting for their reply. Click an agent to see their conversations. On a quiet day, “Replay last hour” plays the past hour at speed.",
          )}
        </div>
      )}

      {problem && status !== "denied" && <div className="lvd-hud lvd-problem">{problem}</div>}

      <aside className="lvd-hud lvd-kpis" aria-label={t("المؤشرات", "Indicators")}>
        <div className="lvd-h2" role="heading" aria-level={2}>{t("آخر ٥ دقايق · مباشر من MegaChat", "Last 5 minutes · live from MegaChat")}</div>
        <div className="lvd-stats">
          <div className="lvd-stat in">
            <span className="k">{t("داخلة/دقيقة", "In / min")}</span>
            <span className="v">{k ? k.inPerMin.toFixed(1) : "—"}</span>
            <span className="sub">{t("رسالة من العملاء", "from customers")}</span>
          </div>
          <div className="lvd-stat out">
            <span className="k">{t("ردود/دقيقة", "Replies / min")}</span>
            <span className="v">{k ? k.outPerMin.toFixed(1) : "—"}</span>
            <span className="sub">{t("من الموظفين", "from agents")}</span>
          </div>
          <div className="lvd-stat wait">
            <span className="k">{t("مستنيين رد", "Waiting")}</span>
            <span className="v">{k ? k.waiting : "—"}</span>
            <span className="sub">
              {k && k.unassignedWaiting ? t(`${k.unassignedWaiting} من غير موظف · `, `${k.unassignedWaiting} unassigned · `) : ""}
              {t("أقدم", "oldest")}: {k && k.oldestWaitSec !== null ? dur(k.oldestWaitSec, lang) : "—"}
            </span>
          </div>
          <div className="lvd-stat resp">
            <span className="k">{t("متوسط أول رد", "Avg first reply")}</span>
            <span className="v">
              {k && k.avgFirstReplySec !== null ? (
                <>
                  {mmss(k.avgFirstReplySec)}
                  <small>{t("د", "min")}</small>
                </>
              ) : (
                "—"
              )}
            </span>
            <span className={`sub${k && k.lateNow ? " alarm" : ""}`}>
              {t(
                `متأخرين +${k ? Math.round(k.lateAfterSec / 60) : 10} د: ${k ? k.lateNow : 0}`,
                `Late +${k ? Math.round(k.lateAfterSec / 60) : 10}m: ${k ? k.lateNow : 0}`,
              )}
            </span>
          </div>
        </div>
        <canvas ref={sparkRef} className="lvd-spark" width={488} height={108} aria-label={t("داخل وخارج لكل دقيقة", "In and out per minute")} />
        <div className="lvd-sparklegend">
          <span style={cssVar("#9CCBFF")}>{t("داخل", "In")}</span>
          <span style={cssVar("#BFFBE0")}>{t("ردود", "Replies")}</span>
          <span style={cssVar("#8E98B8")}>{t("آخر ٢٠ دقيقة", "Last 20 min")}</span>
        </div>
        <div className="lvd-h2" role="heading" aria-level={2}>{t("آخر ٢٤ ساعة حسب البراند", "Last 24 h by brand")}</div>
        <div className="lvd-bars">
          {Object.entries(k?.brandDay || {})
            .sort((a, b) => b[1] - a[1])
            .map(([b, n]) => (
              <div key={b} className="lvd-bar" style={cssVar(BRAND_COLOR[b] || BRAND_COLOR.other)}>
                <span>{brandName(b, lang)}</span>
                <span className="track">
                  <span className="fill" style={{ width: `${(n / brandMax) * 100}%` }} />
                </span>
                <span className="n">{n}</span>
              </div>
            ))}
        </div>
        <div className="lvd-h2" role="heading" aria-level={2}>{t("عملاء جايين من إعلانات · ٢٤ ساعة", "Customers from ads · 24 h")}</div>
        <div className="lvd-sources">
          {(Object.keys(SOURCE_INFO) as (keyof typeof SOURCE_INFO)[]).map((s) => (
            <span key={s} style={cssVar(SOURCE_INFO[s].color)}>
              <i />
              {sourceName(s, lang)} <b>{k?.sourceDay[s] || 0}</b>
            </span>
          ))}
        </div>
      </aside>

      <section className="lvd-hud lvd-ticker" aria-label={t("اللي بيحصل دلوقتي", "Happening now")}>
        <div className="lvd-h2" role="heading" aria-level={2}>{t("اللي بيحصل دلوقتي", "Happening now")}</div>
        <ol>
          {feed.length === 0 && <li className="empty">{t("مستنيين أول رسالة…", "Waiting for the first message…")}</li>}
          {feed.map((f) => (
            <li key={f.id}>
              <time>{f.time}</time>
              <i style={cssVar(f.color)} />
              <span dangerouslySetInnerHTML={{ __html: f.html }} />
            </li>
          ))}
        </ol>
      </section>

      <div className="lvd-hud lvd-legend" aria-label={t("دليل الألوان", "Colour key")}>
        <span>
          <i style={{ background: "#3DA5FF", boxShadow: "0 0 8px #3DA5FF" }} />
          {t("رسالة عميل", "Customer message")}
        </span>
        <span>
          <i style={{ background: "#BFFBE0", boxShadow: "0 0 8px #BFFBE0" }} />
          {t("رد الموظف", "Agent reply")}
        </span>
        <span>
          <i style={{ background: "#FFC857" }} />
          {t("مستنية توزيع", "Waiting to be assigned")}
        </span>
        <span>
          <i style={{ background: "#FF5D63" }} />
          {t("متأخرة", "Late")}
        </span>
        <span>
          <b className="srcdemo">{sourceName("facebook", lang)}</b>
          {t("جاية من إعلان", "From an ad")}
        </span>
      </div>

      {panelAgent && (
        <div className="lvd-hud lvd-agent-panel">
          <header>
            <div className="lvd-h3" role="heading" aria-level={3}>{panelAgent.name}</div>
            <button type="button" className="lvd-btn" aria-label={t("قفل", "Close")} onClick={() => setAgentOpen(null)}>
              ✕
            </button>
          </header>
          <div className="meta">
            {panelAgent.team} ·{" "}
            {t(
              `${panelAgent.open} محادثة في آخر ٢٤ ساعة · ${panelAgent.waiting} مستنية رد`,
              `${panelAgent.open} conversations in the last 24 h · ${panelAgent.waiting} waiting`,
            )}
          </div>
          <ul>
            {panelAgent.conversations.length === 0 && <li className="empty">{t("مفيش محادثات معاه في آخر ٢٤ ساعة.", "No conversations in the last 24 hours.")}</li>}
            {panelAgent.conversations.map((c) => (
              <li key={c.customer} style={cssVar(BRAND_COLOR[c.brand] || BRAND_COLOR.other)}>
                <i />
                <span>
                  {t("عميل", "Customer")} …{c.tail} · {lineLabel.get(c.line) || c.line || brandName(c.brand, lang)}
                  {c.source && (
                    <>
                      <br />
                      <span className="src" style={cssVar(SOURCE_INFO[c.source].color)}>
                        {t("من إعلان على", "From an ad on")} {sourceName(c.source, lang)}
                      </span>
                    </>
                  )}
                </span>
                <em className={c.waitingSec !== null ? "wait" : ""}>{c.waitingSec !== null ? t(`مستني ${dur(c.waitingSec, lang)}`, `waiting ${dur(c.waitingSec, lang)}`) : t("اتردّ عليه", "answered")}</em>
              </li>
            ))}
          </ul>
        </div>
      )}

      {status === "loading" && <div className="lvd-center">{t("بيحمّل البث…", "Loading the live feed…")}</div>}
      {status === "nogl" && (
        <div className="lvd-center">
          <div>
            <b>{t("المتصفح ده مش بيدعم العرض ثلاثي الأبعاد", "This browser cannot show the 3D view")}</b>
            <p>{t("افتح الصفحة من Chrome أو Edge على كمبيوتر.", "Open the page in Chrome or Edge on a computer.")}</p>
          </div>
        </div>
      )}
      {status === "denied" && (
        <div className="lvd-center">
          <div>
            <b>{problem}</b>
          </div>
        </div>
      )}
      {status === "error" && (
        <div className="lvd-center">
          <div>
            <b>{t("مقدرناش نوصل للبث", "Could not reach the live feed")}</b>
            <p>{t("بنحاول تاني لوحدنا كل كام ثانية.", "Retrying on its own every few seconds.")}</p>
          </div>
        </div>
      )}
    </div>
  );
}

const CSS = `
.lvd {
  --night:#070B18; --panel:rgba(13,19,38,.78); --panel-solid:#0E1530; --hair:rgba(150,172,255,.16);
  --fg:#E8ECF7; --muted:#8E98B8; --sand:#E9D6AE; --wait:#FFC857; --late:#FF5D63; --reply:#BFFBE0;
  --display:"Readex Pro","IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;
  --body:"IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif;
  --num:"IBM Plex Mono",ui-monospace,"Cascadia Mono",Consolas,monospace;
  position:relative; height:100%; min-height:640px; overflow:hidden; background:var(--night); color:var(--fg);
  font-family:var(--body); color-scheme:dark; border-radius:0;
}
.lvd:fullscreen { min-height:100vh; }
/* The dashboard's light theme colours every span/li/small directly (dark navy), which would
   beat inheritance here; inside this night-coloured page, text follows its parent. */
.lvd :is(p, span, label, li, small, strong, em, b, h1, h2, h3, time, td, th, dt, dd, summary) { color:inherit; }
.lvd *, .lvd *::before, .lvd *::after { box-sizing:border-box; }
.lvd-stage { position:absolute; inset:0; }
.lvd-stage .lvd-canvas { display:block; }
.lvd-stage .lvd-labels { position:absolute; inset:0; direction:ltr; }
.lvd-anchor { width:0; height:0; left:0; top:0; }
.lvd-agent,.lvd-line,.lvd-core,.lvd-zone,.lvd-team,.lvd-ride { position:absolute; white-space:nowrap; font-family:var(--body); direction:rtl; pointer-events:none; user-select:none; }
.lvd[data-lang="en"] :is(.lvd-agent,.lvd-line,.lvd-core,.lvd-zone,.lvd-team,.lvd-ride) { direction:ltr; }
.lvd-agent { left:0; top:12px; transform:translateX(-50%); display:flex; flex-direction:column; align-items:center; gap:1px; padding:3px 8px; border-radius:8px; background:rgba(10,15,32,.72); border:1px solid var(--hair); pointer-events:auto; cursor:pointer; transition:border-color .2s, background .2s; }
.lvd-agent:hover,.lvd-agent:focus-visible { border-color:var(--sand); background:rgba(20,28,56,.9); outline:none; }
.lvd-agent b { font-family:var(--display); font-weight:600; font-size:12.5px; display:flex; align-items:center; gap:5px; color:var(--fg); }
.lvd-agent .st { width:7px; height:7px; border-radius:50%; background:#3BD38A; }
.lvd-agent .st.busy { background:var(--wait); }
.lvd-agent small { font-size:10.5px; color:var(--muted); display:flex; gap:4px; align-items:center; }
.lvd-agent small .o, .lvd-agent small .w { font:600 10.5px var(--num); padding:0 5px; border-radius:5px; line-height:15px; }
.lvd-agent small .o { color:var(--fg); background:rgba(255,255,255,.08); }
.lvd-agent small .w { color:#1a1405; background:var(--wait); }
.lvd-team { left:0; top:0; transform:translate(-50%,-100%); display:flex; flex-direction:column; align-items:center; padding-bottom:5px; text-align:center; }
.lvd-team b { font-family:var(--display); font-weight:600; font-size:13px; }
.lvd-team small { font-size:10.5px; color:var(--muted); }
.lvd-line { left:0; top:-38px; transform:translateX(-50%); font-size:12px; color:var(--fg); display:flex; align-items:center; gap:6px; padding:3px 8px; border-radius:7px; background:rgba(10,15,32,.55); }
.lvd-line i { width:8px; height:8px; border-radius:2px; background:var(--c); display:inline-block; }
.lvd-line em { font-style:normal; color:var(--muted); font-size:11px; }
.lvd-line.dim { opacity:.25; }
.lvd-core { transform:translate(-50%,0); top:34px; text-align:center; }
.lvd-core b { display:block; font-family:var(--display); font-size:15px; letter-spacing:.02em; color:var(--sand); }
.lvd-core small { font-size:11px; color:var(--muted); }
.lvd-zone { transform:translate(-50%,-50%); font-family:var(--display); font-size:12px; color:var(--muted); letter-spacing:.06em; }
.lvd-zone.big { font-size:13px; color:var(--fg); }
.lvd-ride { left:10px; top:-27px; width:max-content; display:flex; align-items:center; gap:5px; font:600 11px var(--body); padding:2px 8px 2px 7px; border-radius:7px; background:rgba(10,15,32,.9); color:var(--c); border:1px solid color-mix(in srgb, var(--c) 60%, transparent); box-shadow:0 0 12px color-mix(in srgb, var(--c) 30%, transparent); }
.lvd-ride i { width:7px; height:7px; border-radius:50%; background:var(--c); }

.lvd-hud { position:absolute; z-index:5; }
.lvd-top { top:0; left:0; right:0; display:flex; align-items:center; gap:14px; flex-wrap:wrap; padding:12px 16px; background:linear-gradient(to bottom, rgba(7,11,24,.95), rgba(7,11,24,0)); }
.lvd-mark { display:flex; align-items:center; gap:10px; min-width:0; }
.lvd-logo { width:34px; height:34px; border-radius:10px; background:var(--sand); display:grid; place-items:center; flex:none; }
.lvd .lvd-mark .lvd-h1 { font-family:var(--display); font-weight:700; font-size:17px; margin:0; color:var(--fg); }
.lvd .lvd-mark .lvd-h1 span { color:var(--muted); font-weight:500; }
.lvd-live { display:inline-flex; align-items:center; gap:6px; font-family:var(--num); font-size:11px; font-weight:600; letter-spacing:.12em; color:#FF8A8E; border:1px solid rgba(255,93,99,.45); border-radius:999px; padding:3px 9px; }
.lvd-live::before { content:""; width:7px; height:7px; border-radius:50%; background:var(--late); animation:lvd-blink 1.4s infinite; }
.lvd-live.paused { color:var(--muted); border-color:var(--hair); }
.lvd-live.paused::before { background:var(--muted); animation:none; }
.lvd-live.replay { color:var(--sand); border-color:rgba(233,214,174,.45); letter-spacing:0; font-family:var(--body); }
.lvd-live.replay::before { background:var(--sand); }
.lvd-clock { font-family:var(--num); font-size:13px; color:var(--muted); font-variant-numeric:tabular-nums; }
@keyframes lvd-blink { 50% { opacity:.25; } }
.lvd-chips { display:flex; gap:6px; flex-wrap:wrap; margin-inline-start:auto; }
.lvd-chip { display:inline-flex; align-items:center; gap:7px; min-height:34px; padding:0 12px; border-radius:999px; border:1px solid var(--hair); background:rgba(14,21,48,.7); color:var(--fg); font:500 13px var(--body); cursor:pointer; }
.lvd-chip i { width:9px; height:9px; border-radius:50%; background:var(--c); box-shadow:0 0 10px var(--c); }
.lvd-chip[aria-pressed="false"] { color:var(--muted); }
.lvd-chip[aria-pressed="false"] i { background:transparent; box-shadow:none; outline:1.5px solid var(--c); outline-offset:-1.5px; }
.lvd-controls { display:flex; gap:8px; flex-wrap:wrap; flex-basis:100%; }
.lvd-seg { display:inline-flex; border:1px solid var(--hair); border-radius:10px; overflow:hidden; background:rgba(14,21,48,.7); }
.lvd-seg button,.lvd-btn { min-height:34px; padding:0 11px; border:0; background:transparent; color:var(--muted); font:500 12.5px var(--body); cursor:pointer; }
.lvd-seg button[aria-pressed="true"] { background:rgba(233,214,174,.14); color:var(--sand); }
.lvd-seg button:disabled { opacity:.4; cursor:default; }
.lvd-btn { border:1px solid var(--hair); border-radius:10px; background:rgba(14,21,48,.7); color:var(--fg); display:inline-flex; align-items:center; gap:6px; }
.lvd-seg button:focus-visible,.lvd-btn:focus-visible,.lvd-chip:focus-visible { outline:2px solid var(--sand); outline-offset:2px; }

.lvd-kpis { top:112px; right:16px; width:262px; max-height:calc(100% - 128px); overflow-y:auto; padding:14px; border-radius:16px; background:var(--panel); border:1px solid var(--hair); backdrop-filter:blur(10px); display:flex; flex-direction:column; gap:11px; }
.lvd-h2 { margin:0; font:600 11px var(--display); letter-spacing:.06em; color:var(--muted); }
.lvd-stats { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
.lvd-stat { padding:9px 10px; border-radius:11px; background:rgba(255,255,255,.035); border:1px solid rgba(150,172,255,.08); display:flex; flex-direction:column; gap:2px; min-width:0; }
.lvd-stat .k { font-size:11px; color:var(--muted); }
.lvd-stat .v { font:600 22px var(--num); font-variant-numeric:tabular-nums; letter-spacing:-.01em; }
.lvd-stat .v small { font-size:12px; color:var(--muted); font-weight:500; margin-inline-start:3px; }
.lvd-stat.in .v { color:#9CCBFF; } .lvd-stat.out .v { color:var(--reply); } .lvd-stat.wait .v { color:var(--wait); } .lvd-stat.resp .v { color:var(--fg); }
.lvd-stat .sub { font-size:10.5px; color:var(--muted); font-family:var(--num); }
.lvd-stat .sub.alarm { color:var(--late); }
.lvd-spark { width:100%; height:54px; display:block; }
.lvd-sparklegend { display:flex; gap:12px; font-size:11px; color:var(--muted); }
.lvd-sparklegend span::before { content:""; display:inline-block; width:10px; height:2px; margin-inline-end:5px; vertical-align:middle; background:var(--c); }
.lvd-bars { display:flex; flex-direction:column; gap:7px; }
.lvd-bar { display:grid; grid-template-columns:58px 1fr 38px; align-items:center; gap:8px; font-size:12px; }
.lvd-bar .track { height:6px; border-radius:3px; background:rgba(255,255,255,.06); overflow:hidden; }
.lvd-bar .fill { display:block; height:100%; border-radius:3px; background:var(--c); transition:width .6s ease; }
.lvd-bar .n { font-family:var(--num); font-size:11.5px; color:var(--muted); text-align:end; font-variant-numeric:tabular-nums; }
.lvd-sources { display:flex; flex-wrap:wrap; gap:6px; }
.lvd-sources span { display:inline-flex; align-items:center; gap:6px; font-size:12px; padding:3px 9px; border-radius:8px; border:1px solid color-mix(in srgb, var(--c) 45%, transparent); color:var(--fg); }
.lvd-sources i { width:7px; height:7px; border-radius:50%; background:var(--c); }
.lvd-sources b { font-family:var(--num); color:var(--c); }

.lvd-ticker { bottom:16px; left:50%; transform:translateX(-46%); width:420px; max-width:calc(100% - 32px); padding:12px 14px; border-radius:16px; background:var(--panel); border:1px solid var(--hair); backdrop-filter:blur(10px); }
.lvd-ticker ol { list-style:none; margin:8px 0 0; padding:0; display:flex; flex-direction:column; gap:6px; }
.lvd-ticker li { display:grid; grid-template-columns:52px 8px 1fr; gap:8px; align-items:baseline; font-size:12.5px; line-height:1.45; animation:lvd-rise .35s ease; }
.lvd-ticker li.empty { display:block; color:var(--muted); }
.lvd-ticker li time { font-family:var(--num); font-size:11px; color:var(--muted); }
.lvd-ticker li i { width:8px; height:8px; border-radius:50%; background:var(--c); align-self:center; }
.lvd-ticker li span { min-width:0; }
.lvd-ticker li b { font-weight:600; }
.lvd-ticker .late { color:var(--late); } .lvd-ticker .ok { color:var(--reply); }
.lvd .src { font:600 10.5px var(--body); padding:1px 6px; border-radius:5px; background:color-mix(in srgb, var(--c) 22%, transparent); color:var(--c); white-space:nowrap; }
@keyframes lvd-rise { from { opacity:0; transform:translateY(6px); } }
.lvd-legend { top:112px; left:16px; padding:7px 12px; border-radius:14px; background:var(--panel); border:1px solid var(--hair); display:flex; flex-wrap:wrap; justify-content:center; gap:6px 16px; font-size:11.5px; color:var(--muted); max-width:38%; }
.lvd-legend span { display:flex; align-items:center; gap:7px; white-space:nowrap; }
.lvd-legend i { width:9px; height:9px; border-radius:50%; flex:none; }
.lvd-legend .srcdemo { font:600 10.5px var(--body); color:#5B9BFF; padding:1px 7px; border-radius:6px; border:1px solid rgba(91,155,255,.55); background:rgba(10,15,32,.88); }
.lvd-note { top:160px; left:16px; max-width:320px; font-size:12.5px; line-height:1.7; padding:10px 13px; border-radius:12px; background:var(--panel-solid); border:1px solid var(--hair); }
.lvd-problem { top:112px; left:50%; transform:translateX(-50%); font-size:12.5px; padding:6px 12px; border-radius:999px; background:rgba(255,93,99,.14); border:1px solid rgba(255,93,99,.45); color:#FFB4B7; }
.lvd-agent-panel { top:160px; left:16px; width:310px; padding:14px; border-radius:16px; background:var(--panel-solid); border:1px solid rgba(233,214,174,.35); z-index:6; box-shadow:0 20px 60px rgba(0,0,0,.45); }
.lvd-agent-panel header { display:flex; align-items:center; gap:10px; margin-bottom:10px; }
.lvd-agent-panel .lvd-h3 { margin:0; font:600 16px var(--display); flex:1; color:var(--fg); }
.lvd-agent-panel .meta { font-size:12px; color:var(--muted); margin-bottom:10px; }
.lvd-agent-panel ul { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:6px; max-height:300px; overflow-y:auto; }
.lvd-agent-panel li { display:grid; grid-template-columns:8px 1fr auto; gap:8px; align-items:center; font-size:12.5px; padding:7px 9px; border-radius:9px; background:rgba(255,255,255,.04); }
.lvd-agent-panel li.empty { display:block; color:var(--muted); }
.lvd-agent-panel li i { width:8px; height:8px; border-radius:50%; background:var(--c); }
.lvd-agent-panel li em { font-style:normal; font-family:var(--num); font-size:11px; color:var(--muted); }
.lvd-agent-panel li em.wait { color:var(--wait); }
.lvd-center { position:absolute; inset:0; display:grid; place-items:center; text-align:center; padding:24px; z-index:9; color:var(--fg); font-size:14px; background:rgba(7,11,24,.55); }
.lvd-center b { font:600 16px var(--display); display:block; margin-bottom:6px; }
.lvd-center p { margin:0; color:var(--muted); }
@media (max-width: 900px) {
  .lvd-chips { order:3; width:100%; margin-inline-start:0; flex-wrap:nowrap; overflow-x:auto; }
  .lvd-kpis { top:auto; bottom:12px; right:12px; left:12px; width:auto; max-height:none; padding:10px; gap:8px; }
  .lvd-kpis .lvd-h2,.lvd-kpis .lvd-spark,.lvd-kpis .lvd-sparklegend,.lvd-kpis .lvd-bars,.lvd-kpis .lvd-sources { display:none; }
  .lvd-stats { grid-template-columns:repeat(4,minmax(0,1fr)); gap:6px; }
  .lvd-stat .v { font-size:17px; } .lvd-stat .sub { display:none; }
  .lvd-ticker,.lvd-legend,.lvd-note { display:none; }
  .lvd-agent-panel { left:12px; right:12px; width:auto; top:150px; }
  .lvd-agent small,.lvd-line em { display:none; }
}
@media (prefers-reduced-motion: reduce) { .lvd-live::before,.lvd-ticker li { animation:none; } }
`;
