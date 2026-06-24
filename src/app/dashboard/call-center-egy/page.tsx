"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  CalendarDays,
  CircleDot,
  Clock3,
  Headphones,
  Loader2,
  MessageSquareText,
  PhoneCall,
  Radar,
  Search,
  Signal,
  ShieldAlert,
  TimerReset,
  UserRound,
  X,
} from "lucide-react";
import {
  resolveCallCenterAgentProfile,
  type CallCenterAgentProfile,
} from "@/lib/call-center-agents";
import { supabase } from "@/lib/supabase";

type AgentStatus = "Available" | "Busy" | "Wrap-up";
type Priority = "High" | "Medium";

type Lead = {
  id: string;
  name: string;
  city: string;
  priority: Priority;
  phone: string;
  interest: string;
  status?: string;
  description?: string;
};

type ActiveCall = {
  lead: Lead;
  startedAt: number;
  endedAt?: number;
  source: "crm" | "manual";
  manualLogId?: string;
};

type ManualCallLog = {
  id: string;
  agent_username: string;
  agent_display_name: string | null;
  agent_extension: string | null;
  phone_number: string;
  routed_number: string;
  status: string;
  disposition: string | null;
  notes: string | null;
  duration_seconds: number | null;
  started_at: string;
  ended_at: string | null;
  created_at: string;
};

type DuplicateManualCall = {
  phoneNumber: string;
  lastCall: ManualCallLog;
};

const dispositions = ["Interested", "No Answer", "Busy", "Call Back Later"];
const successfulDispositions = new Set(["Interested", "Handled"]);
const defaultAgentProfile = resolveCallCenterAgentProfile({ username: "m_4058" });

function getSessionValue(key: string, fallback = "") {
  if (typeof window === "undefined") return fallback;
  return window.localStorage.getItem(key) || fallback;
}

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function getDateInputValue(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDateRange(dateValue: string) {
  const start = new Date(`${dateValue}T00:00:00`);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);

  return {
    start: start.toISOString(),
    end: end.toISOString(),
  };
}

export default function CallCenterEgyPage() {
  const [agentProfile, setAgentProfile] =
    useState<CallCenterAgentProfile>(defaultAgentProfile);
  const [agentExtension, setAgentExtension] = useState(defaultAgentProfile.extension);
  const [manualDialNumber, setManualDialNumber] = useState("");
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("Available");
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callNotes, setCallNotes] = useState("");
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [callsMadeToday, setCallsMadeToday] = useState(0);
  const [connectedCalls, setConnectedCalls] = useState(0);
  const [isSavingDisposition, setIsSavingDisposition] = useState<string | null>(null);
  const [manualCallLogs, setManualCallLogs] = useState<ManualCallLog[]>([]);
  const [isLoadingManualLogs, setIsLoadingManualLogs] = useState(false);
  const [isSavingManualCall, setIsSavingManualCall] = useState(false);
  const [manualLogDate, setManualLogDate] = useState(() => getDateInputValue());
  const [manualLogSearch, setManualLogSearch] = useState("");
  const [duplicateManualCall, setDuplicateManualCall] = useState<DuplicateManualCall | null>(null);
  const [dailyRegisteredCalls, setDailyRegisteredCalls] = useState(0);

  const connectedRatio = useMemo(() => {
    if (!callsMadeToday) return 0;
    return Math.round((connectedCalls / callsMadeToday) * 100);
  }, [callsMadeToday, connectedCalls]);

  useEffect(() => {
    const nextProfile = resolveCallCenterAgentProfile({
      username: getSessionValue("ops_matrix_username", "m_4058"),
      displayName: getSessionValue("ops_matrix_display_name"),
      suiteCrmUserId: getSessionValue("ops_matrix_suitecrm_user_id"),
      extension:
        getSessionValue("ops_matrix_cloud_extension") ||
        getSessionValue("ops_matrix_sip_extension"),
    });

    setAgentProfile(nextProfile);
    setAgentExtension(nextProfile.extension);

    if (nextProfile.suiteCrmUserId) {
      window.localStorage.setItem("ops_matrix_suitecrm_user_id", nextProfile.suiteCrmUserId);
    }
    if (nextProfile.extension) {
      window.localStorage.setItem("ops_matrix_cloud_extension", nextProfile.extension);
      window.localStorage.setItem("ops_matrix_sip_extension", nextProfile.extension);
      window.localStorage.setItem("it_webrtc_inbound_extension", nextProfile.extension);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadManualCallLogs = async () => {
      if (!agentProfile.username || agentProfile.username === "unknown-agent") return;

      const searchDigits = manualLogSearch.replace(/\D/g, "");
      const selectedRange = getDateRange(manualLogDate);
      let query = supabase
        .from("call_center_manual_calls")
        .select("*")
        .eq("agent_username", agentProfile.username)
        .order("started_at", { ascending: false });

      if (searchDigits) {
        query = query.ilike("phone_number", `%${searchDigits}%`).limit(100);
      } else {
        query = query.gte("started_at", selectedRange.start).lt("started_at", selectedRange.end).limit(100);
      }

      setIsLoadingManualLogs(true);
      const { data, error } = await query;

      if (!isMounted) return;

      if (error) {
        console.warn("[Call Center EGY] Unable to load manual call logs.", error);
        setLastMessage("Manual call log table is not ready. Run the Supabase SQL script first.");
        setManualCallLogs([]);
      } else {
        setManualCallLogs((data ?? []) as ManualCallLog[]);
      }

      setIsLoadingManualLogs(false);
    };

    void loadManualCallLogs();
    return () => {
      isMounted = false;
    };
  }, [agentProfile.username, manualLogDate, manualLogSearch]);

  useEffect(() => {
    let isMounted = true;

    const loadTodayRegisteredCalls = async () => {
      if (!agentProfile.username || agentProfile.username === "unknown-agent") return;

      const todayRange = getDateRange(getDateInputValue());
      const { count, error } = await supabase
        .from("call_center_manual_calls")
        .select("id", { count: "exact", head: true })
        .eq("agent_username", agentProfile.username)
        .gte("started_at", todayRange.start)
        .lt("started_at", todayRange.end);

      if (!isMounted) return;

      if (error) {
        console.warn("[Call Center EGY] Unable to count today's manual calls.", error);
        setDailyRegisteredCalls(0);
      } else {
        setDailyRegisteredCalls(count ?? 0);
      }
    };

    void loadTodayRegisteredCalls();
    return () => {
      isMounted = false;
    };
  }, [agentProfile.username, manualCallLogs]);

  useEffect(() => {
    if (!activeCall) {
      setElapsedSeconds(0);
      return;
    }

    if (activeCall.endedAt) {
      setElapsedSeconds(Math.floor((activeCall.endedAt - activeCall.startedAt) / 1000));
      return;
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - activeCall.startedAt) / 1000));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeCall]);

  useEffect(() => {
    const handleSipCallState = (event: Event) => {
      const state = (event as CustomEvent<{ state?: string }>).detail?.state;

      if (state === "ringing" || state === "active") {
        setAgentStatus("Busy");
        return;
      }

      if (state === "idle") {
        setAgentStatus("Wrap-up");
        setActiveCall((current) => {
          if (current) {
            setLastMessage("Call ended. Choose a disposition to save the result.");
            return current.endedAt ? current : { ...current, endedAt: Date.now() };
          }
          setAgentStatus("Available");
          return null;
        });
      }
    };

    window.addEventListener("ops:sip-call-state", handleSipCallState);
    return () => window.removeEventListener("ops:sip-call-state", handleSipCallState);
  }, []);

  const dispatchSipCall = (target: string, name: string) => {
    const cleanedTarget = target.replace(/[^\d*#]/g, "");
    if (!cleanedTarget) return;

    window.dispatchEvent(
      new CustomEvent("ops:sip-outbound-call", {
        detail: {
          ext: cleanedTarget,
          name,
        },
      }),
    );
  };

  const handleManualDial = async () => {
    const cleanedNumber = manualDialNumber.replace(/\D/g, "");
    if (!cleanedNumber || isSavingManualCall) return;

    const routedNumber = `8${cleanedNumber}`;
    const startedAt = new Date().toISOString();
    setIsSavingManualCall(true);

    const { data: existingLog, error: duplicateCheckError } = await supabase
      .from("call_center_manual_calls")
      .select("*")
      .eq("agent_username", agentProfile.username)
      .eq("phone_number", cleanedNumber)
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (duplicateCheckError) {
      setIsSavingManualCall(false);
      setLastMessage("Could not check previous manual calls. Run the Supabase SQL script then try again.");
      console.warn("[Call Center EGY] Unable to check duplicate manual call.", duplicateCheckError);
      return;
    }

    if (existingLog) {
      setIsSavingManualCall(false);
      setDuplicateManualCall({
        phoneNumber: cleanedNumber,
        lastCall: existingLog as ManualCallLog,
      });
      setLastMessage("This number was called before and cannot be dialed again from manual dialing.");
      return;
    }

    const { data, error } = await supabase
      .from("call_center_manual_calls")
      .insert({
        agent_username: agentProfile.username,
        agent_display_name: agentProfile.displayName,
        agent_extension: agentExtension || null,
        phone_number: cleanedNumber,
        routed_number: routedNumber,
        status: "Dialed",
        started_at: startedAt,
      })
      .select("*")
      .single();

    if (error) {
      setIsSavingManualCall(false);
      setLastMessage("Manual call was not saved. Run the Supabase SQL script then try again.");
      console.warn("[Call Center EGY] Unable to save manual call log.", error);
      return;
    }

    const savedLog = data as ManualCallLog;
    const shouldShowInCurrentHistory =
      manualLogSearch.replace(/\D/g, "")
        ? savedLog.phone_number.includes(manualLogSearch.replace(/\D/g, ""))
        : getDateInputValue(new Date(savedLog.started_at)) === manualLogDate;

    if (shouldShowInCurrentHistory) {
      setManualCallLogs((current) => [savedLog, ...current].slice(0, 100));
    }
    if (getDateInputValue(new Date(savedLog.started_at)) === getDateInputValue()) {
      setDailyRegisteredCalls((current) => current + 1);
    }
    dispatchSipCall(routedNumber, `Mobile ${cleanedNumber}`);
    setLastMessage(`Manual call saved and sent to routed number ${routedNumber}.`);
    setCallsMadeToday((current) => current + 1);
    setActiveCall({
      lead: {
        id: `manual-${savedLog.id}`,
        name: `Manual Mobile Call`,
        city: "Egypt",
        priority: "Medium",
        phone: cleanedNumber,
        interest: "Manual outbound call",
        status: "Manual",
      },
      startedAt: Date.now(),
      source: "manual",
      manualLogId: savedLog.id,
    });
    setAgentStatus("Busy");
    setManualDialNumber("");
    setIsSavingManualCall(false);
  };

  const saveDisposition = async (disposition: string) => {
    if (!activeCall) return;

    const completedLead = activeCall.lead;
    setIsSavingDisposition(disposition);
    try {
      if (activeCall.source === "manual") {
        const endedAt = new Date().toISOString();
        const { data, error } = await supabase
          .from("call_center_manual_calls")
          .update({
            status: "Completed",
            disposition,
            notes: callNotes.trim() || null,
            duration_seconds: elapsedSeconds,
            ended_at: endedAt,
          })
          .eq("id", activeCall.manualLogId)
          .select("*")
          .single();

        if (error) throw error;

        setManualCallLogs((current) =>
          current.map((log) => (log.id === activeCall.manualLogId ? (data as ManualCallLog) : log)),
        );
        setLastMessage(`Manual call saved: ${disposition}`);
        if (successfulDispositions.has(disposition)) {
          setConnectedCalls((current) => current + 1);
        }
        setActiveCall(null);
        setAgentStatus("Wrap-up");
        setCallNotes("");
        return;
      }

      setLastMessage(`Call saved: ${completedLead.name}`);
    } catch (error) {
      setLastMessage(error instanceof Error ? error.message : "Unable to save disposition");
    } finally {
      setIsSavingDisposition(null);
    }
  };

  const statusTone =
    agentStatus === "Available"
      ? "border-emerald-300/35 bg-emerald-500/10 text-emerald-100"
      : agentStatus === "Busy"
        ? "border-rose-300/35 bg-rose-500/10 text-rose-100"
        : "border-amber-300/35 bg-amber-500/10 text-amber-100";

  return (
    <div
      className="min-h-screen space-y-5 rounded-[1.5rem] text-left text-slate-100"
      dir="ltr"
    >
      {duplicateManualCall && (
        <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xl">
          <div className="w-full max-w-lg rounded-[2rem] border border-amber-300/35 bg-slate-950/98 p-5 shadow-[0_0_90px_rgba(251,191,36,0.22)]">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-300/35 bg-amber-500/10 text-amber-200">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.22em] text-amber-200/80">
                    Previously Registered Number
                  </p>
                  <h2 className="mt-1 text-2xl font-black text-white">
                    This number cannot be dialed again
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateManualCall(null)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-rose-300/35 hover:bg-rose-500/10 hover:text-rose-100"
                aria-label="Close duplicate warning"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 rounded-3xl border border-white/10 bg-slate-900/45 p-4">
              <p className="text-sm leading-7 text-slate-200">
                Number <span className="font-mono font-black text-amber-100">{duplicateManualCall.phoneNumber}</span> is already saved in the manual call history.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3">
                  <p className="text-xs text-slate-500">Registered Date</p>
                  <p className="mt-1 font-bold text-white">
                    {new Date(duplicateManualCall.lastCall.started_at).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3">
                  <p className="text-xs text-slate-500">Last Result</p>
                  <p className="mt-1 font-bold text-white">
                    {duplicateManualCall.lastCall.disposition || duplicateManualCall.lastCall.status}
                  </p>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDuplicateManualCall(null)}
              className="mt-5 inline-flex w-full items-center justify-center rounded-2xl border border-amber-300/35 bg-amber-500/10 px-4 py-3 text-sm font-black text-amber-100 transition hover:bg-amber-500/20"
            >
              OK, show history instead
            </button>
          </div>
        </div>
      )}

      <section className="relative overflow-hidden rounded-3xl border border-emerald-200/10 bg-slate-950/82 p-6 shadow-[0_20px_70px_rgba(2,6,23,0.38)]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-emerald-300/55 to-transparent" />
        <div className="relative grid gap-6 xl:grid-cols-[1fr_560px] xl:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
              <Radar className="h-3.5 w-3.5" />
              Sanad Call Registration Console
            </p>
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
              Call Center EGY
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-200/85">
              Manual mobile call registration, daily call history, duplicate prevention, and
              secure follow-up for the active Egyptian call-center agent.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-slate-900/80 p-4">
              <p className="text-xs text-slate-400">Logged Agent</p>
              <div className="mt-2 flex items-center gap-2 text-lg font-black text-white">
                <UserRound className="h-5 w-5 text-cyan-300" />
                {agentProfile.displayName}
              </div>
            </div>
            <div className={`rounded-3xl border p-4 ${statusTone}`}>
              <p className="text-xs opacity-80">Agent Status</p>
              <select
                value={agentStatus}
                onChange={(event) => setAgentStatus(event.target.value as AgentStatus)}
                className="mt-2 w-full rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm font-bold outline-none"
              >
                <option>Available</option>
                <option>Busy</option>
                <option>Wrap-up</option>
              </select>
            </div>
            <label className="rounded-2xl border border-emerald-300/25 bg-slate-900/80 p-4 sm:col-span-2">
              <span className="text-xs text-slate-400">Direct Mobile Dial</span>
              <div className="mt-2 flex gap-2">
                <input
                  value={manualDialNumber}
                  onChange={(event) => setManualDialNumber(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleManualDial();
                    }
                  }}
                  placeholder="01212332993"
                  inputMode="tel"
                  className="min-w-0 flex-1 rounded-xl border border-emerald-300/20 bg-slate-950/90 px-3 py-2 font-mono text-sm text-emerald-100 outline-none transition placeholder:text-slate-600 focus:border-emerald-300/60"
                />
                <button
                  type="button"
                  onClick={handleManualDial}
                  disabled={!manualDialNumber.replace(/\D/g, "") || isSavingManualCall}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 text-sm font-black text-emerald-100 shadow-[0_0_22px_rgba(16,185,129,0.16)] transition hover:-translate-y-0.5 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                  title="Call with prefix 8"
                >
                  {isSavingManualCall ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
                  {isSavingManualCall ? "Saving" : "Call"}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Prefix 8 is added automatically before dialing.
              </p>
            </label>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          { label: "Calls Made Today", value: callsMadeToday, icon: PhoneCall, tone: "text-emerald-200" },
          { label: "Registered Today", value: dailyRegisteredCalls, icon: CalendarDays, tone: "text-cyan-200" },
          { label: "Connected Calls Ratio", value: `${connectedRatio}%`, icon: Signal, tone: "text-violet-200" },
        ].map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className="rounded-2xl border border-white/10 bg-slate-950/84 p-5 shadow-[0_18px_50px_rgba(2,6,23,0.26)]"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500">
                  {metric.label}
                </span>
                <Icon className={`h-5 w-5 ${metric.tone}`} />
              </div>
              <p className="mt-4 text-4xl font-black tracking-tight text-white">{metric.value}</p>
              <span className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                <CircleDot className="h-3 w-3 fill-emerald-300" />
                Live
              </span>
            </div>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="rounded-[1.5rem] border border-emerald-200/10 bg-slate-950/84 p-5 shadow-[0_24px_70px_rgba(2,6,23,0.34)]">
          <div className="rounded-[1.25rem] border border-emerald-300/15 bg-slate-900/72 p-4 shadow-[0_0_55px_rgba(16,185,129,0.08)]">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300/80">
                    Manual Calls Log
                  </p>
                  <h3 className="mt-1 text-xl font-black text-white">Saved mobile dials</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {manualLogSearch.replace(/\D/g, "")
                      ? "Searching all saved history by phone number"
                      : `Daily history for ${new Date(`${manualLogDate}T00:00:00`).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}`}
                  </p>
                </div>
                {isLoadingManualLogs ? (
                  <Loader2 className="h-5 w-5 animate-spin text-emerald-300" />
                ) : (
                  <span className="rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-100">
                    {manualCallLogs.length}
                  </span>
                )}
              </div>

              <div className="mb-4 grid gap-3 xl:grid-cols-[1fr_1.2fr]">
                <label className="block">
                  <span className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-300">
                    <CalendarDays className="h-3.5 w-3.5 text-emerald-300" />
                    History Date
                  </span>
                  <input
                    type="date"
                    value={manualLogDate}
                    onChange={(event) => setManualLogDate(event.target.value || getDateInputValue())}
                    className="h-11 w-full rounded-2xl border border-white/10 bg-slate-950/70 px-3 text-sm font-bold text-slate-100 outline-none transition focus:border-emerald-300/45"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-300">
                    <Search className="h-3.5 w-3.5 text-cyan-300" />
                    Search Number
                  </span>
                  <div className="flex gap-2">
                    <input
                      value={manualLogSearch}
                      onChange={(event) => setManualLogSearch(event.target.value)}
                      placeholder="Search all history"
                      inputMode="tel"
                      className="h-11 min-w-0 flex-1 rounded-2xl border border-white/10 bg-slate-950/70 px-3 font-mono text-sm text-cyan-100 outline-none transition placeholder:text-slate-600 focus:border-cyan-300/45"
                    />
                    {manualLogSearch && (
                      <button
                        type="button"
                        onClick={() => setManualLogSearch("")}
                        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-slate-900/60 text-slate-300 transition hover:border-cyan-300/35 hover:bg-cyan-500/10 hover:text-cyan-100"
                        aria-label="Clear phone search"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </label>
              </div>

              <div className="custom-scrollbar max-h-[520px] space-y-3 overflow-y-auto pr-2">
                {!isLoadingManualLogs && manualCallLogs.length === 0 && (
                  <div className="rounded-3xl border border-dashed border-emerald-300/20 bg-slate-950/35 p-7 text-center text-sm text-slate-400">
                    {manualLogSearch.replace(/\D/g, "")
                      ? "No saved manual calls match this number."
                      : "No manual calls saved for this date. Use Direct Mobile Dial above."}
                  </div>
                )}

                {manualCallLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-3xl border border-white/10 bg-slate-900/35 p-4 transition hover:border-emerald-300/35 hover:bg-slate-900/55"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-lg font-black text-white">
                          {log.phone_number}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Routed as {log.routed_number} via ext {log.agent_extension || "-"}
                        </p>
                      </div>
                      <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-bold text-cyan-100">
                        {log.disposition || log.status}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-300">
                      <span className="rounded-2xl border border-white/10 bg-slate-950/55 px-3 py-2">
                        {new Date(log.started_at).toLocaleString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <span className="rounded-2xl border border-white/10 bg-slate-950/55 px-3 py-2 text-right font-mono">
                        {log.duration_seconds === null ? "--:--" : formatDuration(log.duration_seconds)}
                      </span>
                    </div>

                    {log.notes && (
                      <p className="mt-3 line-clamp-2 rounded-2xl border border-white/10 bg-slate-950/45 px-3 py-2 text-xs leading-5 text-slate-300">
                        {log.notes}
                      </p>
                    )}
                  </div>
                ))}
              </div>
          </div>
        </div>

        <aside className="rounded-[1.5rem] border border-emerald-300/15 bg-slate-950/84 p-5 shadow-[0_0_70px_rgba(16,185,129,0.08)]">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300/80">
                Call Control
              </p>
              <h2 className="mt-1 text-xl font-black text-white">Agent Cockpit</h2>
            </div>
            <Headphones className="h-6 w-6 text-emerald-300" />
          </div>

          <div className="rounded-3xl border border-white/10 bg-slate-900/45 p-4">
            <p className="text-xs text-slate-400">Current Call</p>
            <h3 className="mt-2 text-lg font-black text-white">
              {activeCall ? activeCall.lead.name : "No active call"}
            </h3>
            <p className="mt-2 font-mono text-xs text-emerald-200">
              Outbound SIP bridge through extension {agentExtension}
            </p>
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-cyan-300/20 bg-cyan-500/10 px-4 py-3">
              <span className="inline-flex items-center gap-2 text-sm text-cyan-100">
                <Clock3 className="h-4 w-4" />
                Duration
              </span>
              <span className="font-mono text-2xl font-black text-white">
                {formatDuration(elapsedSeconds)}
              </span>
            </div>
          </div>

          <label className="mt-4 block">
            <span className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-slate-200">
              <MessageSquareText className="h-4 w-4 text-cyan-300" />
              Call Notes
            </span>
            <textarea
              value={callNotes}
              onChange={(event) => setCallNotes(event.target.value)}
              placeholder="Write short call notes for SuiteCRM history..."
              className="min-h-32 w-full resize-none rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-cyan-300/45"
            />
          </label>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {dispositions.map((disposition) => (
              <button
                key={disposition}
                type="button"
                onClick={() => void saveDisposition(disposition)}
                disabled={!activeCall || Boolean(isSavingDisposition)}
                className="rounded-2xl border border-white/10 bg-slate-900/60 px-3 py-3 text-xs font-bold text-slate-200 transition hover:border-cyan-300/35 hover:bg-cyan-500/10 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSavingDisposition === disposition ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Saving
                  </span>
                ) : (
                  disposition
                )}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveCall(null);
              setAgentStatus("Available");
              setLastMessage("Call control reset.");
            }}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-amber-300/30 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-100 transition hover:bg-amber-500/20"
          >
            <TimerReset className="h-4 w-4" />
            End / Reset Call
          </button>

          {lastMessage && (
            <div className="mt-4 rounded-2xl border border-cyan-300/20 bg-cyan-500/10 px-4 py-3 text-xs leading-6 text-cyan-100">
              <Activity className="mr-2 inline h-4 w-4" />
              {lastMessage}
            </div>
          )}
        </aside>
      </section>
    </div>
  );
}
