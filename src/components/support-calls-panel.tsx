"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Delete, PhoneCall, PhoneIncoming, PhoneOff, PhoneOutgoing, RefreshCw } from "lucide-react";
import { sipExtensionForUsername } from "@/components/inbound-call-receiver";
import {
  createBirdieCallLog,
  fetchBirdieCallLogs,
  patchBirdieCallLog,
} from "@/lib/birdie-call-center-client";
import type { CallCenterLogRow } from "@/lib/call-center-db";
import { normalizeSupportSaudiDial } from "@/lib/support-dial";
import { useLanguage } from "@/context/LanguageContext";

type Me = { username: string; name: string } | null;
type LiveState = "idle" | "calling" | "ringing" | "connected" | "ended" | "failed";
type Dir = "all" | "outbound" | "inbound";

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtDuration(seconds: number | null | undefined) {
  const s = Math.max(0, Math.floor(Number(seconds || 0)));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function fmtTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

/**
 * The Birdie Technical Support "Calls" view — a softphone dialer + today's call
 * log for the logged-in support agent. Calls ride the globally-mounted SIP
 * engine (InboundCallReceiver in the dashboard shell): we only dispatch the dial
 * event and mirror its live state, and we log every call to the Birdie table so
 * the agent (and the manager's reports) can see the history.
 */
export function SupportCallsPanel() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [me, setMe] = useState<Me>(null);
  const [dial, setDial] = useState("");
  const [live, setLive] = useState<LiveState>("idle");
  const [liveLabel, setLiveLabel] = useState("");
  const [liveNumber, setLiveNumber] = useState("");
  const [logs, setLogs] = useState<CallCenterLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dirFilter, setDirFilter] = useState<Dir>("all");

  const activeLogId = useRef<string | null>(null);
  const callStartedAt = useRef<number | null>(null);

  const ext = sipExtensionForUsername(me?.username);

  const loadLogs = useCallback(async (username: string) => {
    setLoading(true);
    try {
      const rows = await fetchBirdieCallLogs({ agentUsername: username, date: todayKey() });
      setLogs(rows);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j.authenticated) {
          const u = { username: String(j.username || "").toLowerCase(), name: j.name || j.username || "" };
          setMe(u);
          if (u.username) void loadLogs(u.username);
        }
      })
      .catch(() => setMe(null));
  }, [loadLogs]);

  // Mirror live outbound state coming from the SIP engine + close the call log.
  useEffect(() => {
    const onOutState = (e: Event) => {
      const detail = (e as CustomEvent).detail as { state?: string; name?: string; ext?: string; message?: string };
      const state = String(detail?.state || "");
      if (state === "Calling") { setLive("calling"); setLiveLabel(t("جاري الاتصال…", "Calling…")); }
      else if (state === "Ringing") { setLive("ringing"); setLiveLabel(t("بيرن…", "Ringing…")); }
      else if (state === "Connected") {
        setLive("connected"); setLiveLabel(t("مكالمة جارية", "In call"));
        if (callStartedAt.current == null) callStartedAt.current = Date.now();
      } else if (state === "Ended" || state === "Failed") {
        const failed = state === "Failed";
        setLive(failed ? "failed" : "ended");
        setLiveLabel(failed ? (detail?.message || t("فشل الاتصال", "Call failed")) : t("انتهت المكالمة", "Call ended"));
        void closeActiveLog(failed ? "Dialed" : "Completed");
        window.setTimeout(() => { setLive("idle"); setLiveLabel(""); setLiveNumber(""); }, 3500);
      }
    };
    window.addEventListener("ops:sip-outbound-call-state", onOutState as EventListener);
    return () => window.removeEventListener("ops:sip-outbound-call-state", onOutState as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  // Log inbound calls handled by the global ring modal.
  useEffect(() => {
    const onInbound = (e: Event) => {
      const detail = (e as CustomEvent).detail as { phase?: string; callerName?: string; callerExt?: string };
      const phase = String(detail?.phase || "");
      const num = String(detail?.callerExt || detail?.callerName || "");
      if (phase === "ringing") {
        setLive("ringing"); setLiveNumber(num); setLiveLabel(t("مكالمة واردة…", "Incoming call…"));
      } else if (phase === "active") {
        setLive("connected"); setLiveLabel(t("مكالمة واردة جارية", "Inbound in call"));
        if (callStartedAt.current == null) callStartedAt.current = Date.now();
        if (!activeLogId.current && me) void openInboundLog(num);
      } else if (phase === "ended" || phase === "rejected") {
        setLive("ended"); setLiveLabel(t("انتهت المكالمة", "Call ended"));
        void closeActiveLog("Inbound");
        window.setTimeout(() => { setLive("idle"); setLiveLabel(""); setLiveNumber(""); }, 3000);
      }
    };
    window.addEventListener("ops:sip-inbound-call", onInbound as EventListener);
    return () => window.removeEventListener("ops:sip-inbound-call", onInbound as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  async function openInboundLog(number: string) {
    if (!me) return;
    try {
      const log = await createBirdieCallLog({
        agent_username: me.username,
        agent_display_name: me.name,
        agent_extension: ext || null,
        phone_number: number.replace(/\D/g, "") || number || "unknown",
        routed_number: ext || "support",
        status: "Inbound",
        started_at: new Date().toISOString(),
      });
      activeLogId.current = log.id;
    } catch {
      /* ignore */
    }
  }

  async function closeActiveLog(status: string) {
    const id = activeLogId.current;
    activeLogId.current = null;
    const startedMs = callStartedAt.current;
    callStartedAt.current = null;
    if (!id) { if (me) void loadLogs(me.username); return; }
    const duration = startedMs ? Math.round((Date.now() - startedMs) / 1000) : 0;
    try {
      await patchBirdieCallLog(id, {
        status,
        ended_at: new Date().toISOString(),
        duration_seconds: duration,
      });
    } catch {
      /* ignore */
    }
    if (me) void loadLogs(me.username);
  }

  async function startCall(rawNumber?: string) {
    const readable = String(rawNumber ?? dial).replace(/\D/g, "");
    if (!readable || !me) return;
    if (!ext) {
      setLive("failed");
      setLiveLabel(t("مفيش اكستنشن مربوط بحسابك — كلّم الأدمن", "No extension linked to your account — contact admin"));
      return;
    }
    // Gateway target: 00 + subscriber (drops 966 / local trunk zero).
    const target = normalizeSupportSaudiDial(readable);
    setLiveNumber(readable);
    setLive("calling");
    setLiveLabel(t("جاري الاتصال…", "Calling…"));
    // Ask the SIP engine to dial (it uses the logged-in agent's own extension).
    window.dispatchEvent(new CustomEvent("ops:sip-outbound-call", { detail: { ext: target, name: readable } }));
    try {
      const log = await createBirdieCallLog({
        agent_username: me.username,
        agent_display_name: me.name,
        agent_extension: ext,
        phone_number: readable,
        routed_number: target,
        status: "Dialed",
        started_at: new Date().toISOString(),
      });
      activeLogId.current = log.id;
    } catch {
      /* ignore */
    }
  }

  function hangup() {
    window.dispatchEvent(new CustomEvent("ops:sip-hangup"));
  }

  const inCall = live === "calling" || live === "ringing" || live === "connected";
  const filtered = logs.filter((l) => {
    if (dirFilter === "all") return true;
    const isInbound = String(l.status || "").toLowerCase() === "inbound";
    return dirFilter === "inbound" ? isInbound : !isInbound;
  });

  const keypad = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,340px)_1fr]" dir={isAr ? "rtl" : "ltr"}>
      {/* Dialer */}
      <div className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-[0_18px_42px_rgba(15,23,42,0.06)]">
        <div className="mb-3 flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
            <PhoneCall className="h-4.5 w-4.5" />
          </span>
          <div>
            <p className="text-sm font-black text-slate-900">{t("اتصال دعم فني", "Support call")}</p>
            <p className="text-[11px] font-semibold text-slate-500">
              {ext ? t(`الاكستنشن بتاعك: ${ext}`, `Your extension: ${ext}`) : t("مفيش اكستنشن مربوط", "No extension linked")}
            </p>
          </div>
        </div>

        <div className="relative">
          <input
            value={dial}
            onChange={(e) => setDial(e.target.value.replace(/[^\d+*#]/g, ""))}
            onKeyDown={(e) => { if (e.key === "Enter") void startCall(); }}
            placeholder={t("اكتب الرقم السعودي…", "Enter Saudi number…")}
            dir="ltr"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-center text-lg font-black tracking-wide text-slate-800 outline-none focus:border-emerald-400"
          />
          {dial && (
            <button onClick={() => setDial((v) => v.slice(0, -1))} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
              <Delete className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {keypad.map((k) => (
            <button
              key={k}
              onClick={() => setDial((v) => v + k)}
              className="rounded-xl border border-slate-200 bg-white py-2.5 text-lg font-black text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50"
            >
              {k}
            </button>
          ))}
        </div>

        <div className="mt-3">
          {inCall ? (
            <button onClick={hangup} className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-3 text-sm font-black text-white transition hover:bg-rose-700">
              <PhoneOff className="h-5 w-5" />{t("إنهاء", "Hang up")}
            </button>
          ) : (
            <button onClick={() => void startCall()} disabled={!dial || !ext} className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-black text-white transition hover:bg-emerald-700 disabled:opacity-50">
              <PhoneCall className="h-5 w-5" />{t("اتصال", "Call")}
            </button>
          )}
        </div>

        {live !== "idle" && (
          <div className={`mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-black ${
            live === "connected" ? "bg-emerald-50 text-emerald-700"
            : live === "failed" ? "bg-rose-50 text-rose-700"
            : live === "ended" ? "bg-slate-100 text-slate-600"
            : "bg-amber-50 text-amber-700"}`}>
            <span className={`h-2 w-2 rounded-full ${inCall ? "animate-pulse bg-current" : "bg-current"}`} />
            <span className="truncate">{liveLabel}{liveNumber ? ` · ${liveNumber}` : ""}</span>
          </div>
        )}
      </div>

      {/* Today's call log */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_18px_42px_rgba(15,23,42,0.06)]">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-sm font-black text-slate-900">{t("مكالمات النهاردة", "Today's calls")}</p>
          <div className="flex items-center gap-1">
            {(["all", "outbound", "inbound"] as Dir[]).map((d) => (
              <button
                key={d}
                onClick={() => setDirFilter(d)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-black transition ${dirFilter === d ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
              >
                {d === "all" ? t("الكل", "All") : d === "outbound" ? t("صادر", "Out") : t("وارد", "In")}
              </button>
            ))}
            <button onClick={() => me && void loadLogs(me.username)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="flex h-32 items-center justify-center text-xs font-bold text-slate-400">
            {loading ? t("بيحمّل…", "Loading…") : t("لا مكالمات النهاردة", "No calls today")}
          </p>
        ) : (
          <div className="max-h-[26rem] space-y-1.5 overflow-y-auto">
            {filtered.map((l) => {
              const isInbound = String(l.status || "").toLowerCase() === "inbound";
              return (
                <div key={l.id} className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5">
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${isInbound ? "bg-sky-100 text-sky-700" : "bg-emerald-100 text-emerald-700"}`}>
                    {isInbound ? <PhoneIncoming className="h-4 w-4" /> : <PhoneOutgoing className="h-4 w-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button
                      onClick={() => void startCall(l.phone_number)}
                      className="truncate font-mono text-sm font-bold text-slate-800 hover:text-emerald-700"
                      dir="ltr"
                      title={t("اتصال تاني", "Call again")}
                    >
                      {l.phone_number}
                    </button>
                    <p className="text-[11px] font-semibold text-slate-400">
                      {fmtTime(l.started_at)} · {isInbound ? t("وارد", "Inbound") : t("صادر", "Outbound")}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-slate-500">{fmtDuration(l.duration_seconds)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
