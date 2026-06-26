"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays,
  CircleDot,
  Clock3,
  Headphones,
  Heart,
  Loader2,
  MessageSquareText,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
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
import { useLanguage } from "@/context/LanguageContext";
import { supabase } from "@/lib/supabase";

type SipPhase = "idle" | "ringing" | "active";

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

const dispositions = [
  { key: "Interested", ar: "مهتم", en: "Interested" },
  { key: "No Answer", ar: "لا رد", en: "No Answer" },
  { key: "Busy", ar: "مشغول", en: "Busy" },
  { key: "Call Back Later", ar: "معاودة لاحقاً", en: "Call Back Later" },
];
const successfulDispositions = new Set(["Interested", "Handled"]);
const defaultAgentProfile = resolveCallCenterAgentProfile({ username: "m_4058" });
const WRAP_UP_MS = 15_000;

const pageCopy = {
  ar: {
    callEndedChooseDisposition: "انتهت المكالمة. اختر نتيجة المكالمة لحفظ السجل.",
    saveCallFailed: "تعذّر حفظ المكالمة. تأكد من جدول call_center_manual_calls في Supabase.",
    redialSuccess: (n: string, r: string) => `إعادة اتصال بالرقم ${n} عبر ${r}`,
    dialSuccess: (r: string) => `تم حفظ المكالمة والاتصال بالرقم ${r}`,
    duplicateCheckFailed: "تعذّر التحقق من السجل السابق. جرّب مرة أخرى.",
    tableNotReady: "جدول سجل المكالمات غير جاهز. شغّل سكربت Supabase أولاً.",
    saveDispositionFailed: "تعذّر حفظ نتيجة المكالمة",
    savedCall: (d: string) => `تم حفظ المكالمة: ${d}`,
    resetPanel: "تم إعادة ضبط لوحة المكالمة.",
    redialName: "إعادة اتصال",
    manualCallName: "مكالمة جوال",
    duplicateTitle: "رقم مسجّل مسبقاً",
    duplicateHeading: "هذا الرقم اتسجّل قبل كده",
    duplicateBody: "موجود في سجل المكالمات. تقدر تشوف التفاصيل أو تعيد الاتصال.",
    lastCallDate: "تاريخ آخر مكالمة",
    lastResult: "آخر نتيجة",
    callAgain: "اتصال مرة أخرى",
    closeViewHistory: "إغلاق وعرض السجل",
    orgBadge: "مؤسسة تطبيق سند — مركز الاتصال",
    pageTitle: "لوحة تسجيل المكالمات",
    pageDesc: "منصة بسيطة وواضحة لفريق سند لتسجيل مكالمات التبرع والمتابعة، مع حفظ السجل اليومي ومنع التكرار غير المقصود.",
    currentAgent: "الموظف الحالي",
    agentStatus: "حالة الوكيل",
    available: "متاح",
    busy: "في مكالمة",
    wrapUp: "تسجيل المتابعة",
    directDial: "اتصال مباشر بجوال",
    saving: "جاري الحفظ",
    dial: "اتصال",
    prefixHint: "يتم إضافة البادئة 8 تلقائياً قبل الاتصال.",
    callsToday: "مكالمات اليوم",
    callsTodayHint: "عدد المكالمات التي بدأتها في هذه الجلسة اليوم",
    registeredToday: "مسجّل اليوم",
    registeredTodayHint: "إجمالي الأرقام المحفوظة في قاعدة البيانات اليوم",
    connectRatio: "نسبة الاتصال",
    connectRatioHint: "نسبة المكالمات الناجحة من إجمالي مكالمات الجلسة",
    live: "مباشر",
    callLog: "سجل المكالمات",
    savedCalls: "المكالمات المحفوظة",
    searchAllHistory: "بحث في كل السجل بالرقم",
    logForDay: (d: string) => `سجل يوم ${d}`,
    historyDate: "تاريخ السجل",
    searchNumber: "بحث بالرقم",
    searchPlaceholder: "ابحث في كل السجل",
    clearSearch: "مسح البحث",
    noMatch: "لا توجد مكالمات مطابقة لهذا الرقم.",
    noCallsToday: "لا توجد مكالمات محفوظة في هذا اليوم. استخدم لوحة الوكيل للاتصال.",
    viaExt: (routed: string, ext: string) => `عبر ${routed} — داخلي ${ext}`,
    duration: "المدة",
    redial: "معاودة الاتصال",
    redialing: "جاري الاتصال...",
    callControl: "التحكم في المكالمة",
    agentPanel: "لوحة الوكيل",
    currentCall: "المكالمة الحالية",
    noActiveCall: "لا توجد مكالمة نشطة",
    extLabel: (ext: string) => `الداخلي ${ext}`,
    callNotes: "ملاحظات المكالمة",
    notesPlaceholder: "اكتب ملاحظات قصيرة عن المكالمة...",
    endReset: "إنهاء / إعادة ضبط",
    savingDisposition: "جاري الحفظ",
    hangUp: "إنهاء المكالمة",
    calling: "جاري الاتصال...",
    connected: "المكالمة متصلة",
    wrapUpRemaining: (s: number) => `متبقي ${s} ثانية لتسجيل النتيجة`,
    useCockpitDial: "استخدم لوحة الوكيل للاتصال.",
  },
  en: {
    callEndedChooseDisposition: "Call ended. Choose a disposition to save the record.",
    saveCallFailed: "Could not save the call. Check call_center_manual_calls in Supabase.",
    redialSuccess: (n: string, r: string) => `Redialing ${n} via ${r}`,
    dialSuccess: (r: string) => `Call saved and dialing ${r}`,
    duplicateCheckFailed: "Could not verify previous records. Try again.",
    tableNotReady: "Call log table is not ready. Run the Supabase SQL script first.",
    saveDispositionFailed: "Could not save disposition",
    savedCall: (d: string) => `Call saved: ${d}`,
    resetPanel: "Call panel reset.",
    redialName: "Redial",
    manualCallName: "Mobile Call",
    duplicateTitle: "Previously Registered",
    duplicateHeading: "This number was saved before",
    duplicateBody: "It exists in call history. You can review details or call again.",
    lastCallDate: "Last call date",
    lastResult: "Last result",
    callAgain: "Call Again",
    closeViewHistory: "Close & View History",
    orgBadge: "Sanad Application Foundation — Call Center",
    pageTitle: "Call Registration Console",
    pageDesc: "A clear workspace for Sanad agents to register donation calls, track daily history, and prevent accidental duplicates.",
    currentAgent: "Current Agent",
    agentStatus: "Agent Status",
    available: "Available",
    busy: "On Call",
    wrapUp: "Wrap-up",
    directDial: "Direct Mobile Dial",
    saving: "Saving",
    dial: "Call",
    prefixHint: "Prefix 8 is added automatically before dialing.",
    callsToday: "Calls Today",
    callsTodayHint: "Calls started in this browser session today",
    registeredToday: "Registered Today",
    registeredTodayHint: "Numbers saved in the database today",
    connectRatio: "Connected Ratio",
    connectRatioHint: "Successful calls out of session total",
    live: "Live",
    callLog: "Call Log",
    savedCalls: "Saved Calls",
    searchAllHistory: "Searching all history by number",
    logForDay: (d: string) => `History for ${d}`,
    historyDate: "History Date",
    searchNumber: "Search Number",
    searchPlaceholder: "Search all history",
    clearSearch: "Clear search",
    noMatch: "No calls match this number.",
    noCallsToday: "No calls saved for this date. Use the Agent Cockpit to dial.",
    viaExt: (routed: string, ext: string) => `via ${routed} — ext ${ext}`,
    duration: "Duration",
    redial: "Redial",
    redialing: "Dialing...",
    callControl: "Call Control",
    agentPanel: "Agent Cockpit",
    currentCall: "Current Call",
    noActiveCall: "No active call",
    extLabel: (ext: string) => `Extension ${ext}`,
    callNotes: "Call Notes",
    notesPlaceholder: "Write short notes about the call...",
    endReset: "End / Reset",
    savingDisposition: "Saving",
    hangUp: "Hang Up",
    calling: "Calling...",
    connected: "Call connected",
    wrapUpRemaining: (s: number) => `${s}s left to save result`,
    useCockpitDial: "Use the Agent Cockpit to dial.",
  },
} as const;

function getLogDurationSeconds(log: ManualCallLog) {
  if (log.duration_seconds !== null && log.duration_seconds >= 0) {
    return log.duration_seconds;
  }
  if (log.ended_at) {
    const start = new Date(log.started_at).getTime();
    const end = new Date(log.ended_at).getTime();
    if (end > start) return Math.floor((end - start) / 1000);
  }
  return null;
}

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
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = pageCopy[language];
  const locale = isAr ? "ar-EG" : "en-GB";

  const [agentProfile, setAgentProfile] =
    useState<CallCenterAgentProfile>(defaultAgentProfile);
  const [agentExtension, setAgentExtension] = useState(defaultAgentProfile.extension);
  const [manualDialNumber, setManualDialNumber] = useState("");
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("Available");
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callNotes, setCallNotes] = useState("");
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
  const [redialingLogId, setRedialingLogId] = useState<string | null>(null);
  const [sipPhase, setSipPhase] = useState<SipPhase>("idle");
  const [wrapUpSecondsLeft, setWrapUpSecondsLeft] = useState(0);

  const canSaveToActiveCall = useMemo(() => {
    if (!activeCall) return false;
    if (!activeCall.endedAt) return true;
    return Date.now() - activeCall.endedAt < WRAP_UP_MS;
  }, [activeCall, wrapUpSecondsLeft]);

  const canHangUp = Boolean(
    activeCall && (sipPhase === "ringing" || sipPhase === "active" || !activeCall.endedAt),
  );
  const isLiveCallBlocking = Boolean(activeCall && !activeCall.endedAt);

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

  const persistCallDuration = async (manualLogId: string, durationSeconds: number) => {
    if (manualLogId.startsWith("pending-")) return;

    const endedAt = new Date().toISOString();
    const { data, error } = await supabase
      .from("call_center_manual_calls")
      .update({
        duration_seconds: durationSeconds,
        ended_at: endedAt,
      })
      .eq("id", manualLogId)
      .select("*")
      .single();

    if (error) {
      console.warn("[Call Center EGY] Unable to persist call duration.", error);
      return;
    }

    setManualCallLogs((current) =>
      current.map((log) => (log.id === manualLogId ? (data as ManualCallLog) : log)),
    );
  };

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
    if (!activeCall?.endedAt) {
      setWrapUpSecondsLeft(0);
      return;
    }

    const deadline = activeCall.endedAt + WRAP_UP_MS;
    const tick = () => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        setWrapUpSecondsLeft(0);
        setActiveCall(null);
        setAgentStatus("Available");
        setSipPhase("idle");
        return false;
      }
      setWrapUpSecondsLeft(Math.ceil(remaining / 1000));
      return true;
    };

    if (!tick()) return;

    const timer = window.setInterval(() => {
      if (!tick()) window.clearInterval(timer);
    }, 500);

    return () => window.clearInterval(timer);
  }, [activeCall?.endedAt, activeCall?.manualLogId]);

  useEffect(() => {
    const handleSipCallState = (event: Event) => {
      const state = (event as CustomEvent<{ state?: string }>).detail?.state;

      if (state === "ringing") {
        setSipPhase("ringing");
        setAgentStatus("Busy");
        return;
      }

      if (state === "active") {
        setSipPhase("active");
        setAgentStatus("Busy");
        return;
      }

      if (state === "idle") {
        setSipPhase("idle");
        setAgentStatus("Wrap-up");
        setActiveCall((current) => {
          if (current) {
            const duration = Math.floor(
              ((current.endedAt ?? Date.now()) - current.startedAt) / 1000,
            );
            if (current.manualLogId && duration >= 0) {
              void persistCallDuration(current.manualLogId, duration);
            }
            return current.endedAt ? current : { ...current, endedAt: Date.now() };
          }
          setAgentStatus("Available");
          return null;
        });
      }
    };

    const handleOutboundState = (event: Event) => {
      const state = (event as CustomEvent<{ state?: string }>).detail?.state;
      if (state === "Calling" || state === "Ringing") setSipPhase("ringing");
      if (state === "Connected") setSipPhase("active");
      if (state === "Ended" || state === "Failed") setSipPhase("idle");
    };

    window.addEventListener("ops:sip-call-state", handleSipCallState);
    window.addEventListener("ops:sip-outbound-call-state", handleOutboundState);
    return () => {
      window.removeEventListener("ops:sip-call-state", handleSipCallState);
      window.removeEventListener("ops:sip-outbound-call-state", handleOutboundState);
    };
  }, [t.callEndedChooseDisposition]);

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

  const prepareForOutboundCall = async () => {
    window.dispatchEvent(new Event("ops:sip-hangup"));
    setSipPhase("idle");
    setWrapUpSecondsLeft(0);
    await new Promise((resolve) => window.setTimeout(resolve, 400));
  };

  const beginActiveCallSession = (
    cleanedNumber: string,
    routedNumber: string,
    manualLogId: string,
    options?: { status?: string; redialName?: boolean },
  ) => {
    dispatchSipCall(routedNumber, `${isAr ? "مكالمة" : "Call"} ${cleanedNumber}`);
    setCallsMadeToday((current) => current + 1);
    setActiveCall({
      lead: {
        id: `manual-${manualLogId}`,
        name: options?.redialName ? t.redialName : t.manualCallName,
        city: "مصر",
        priority: "Medium",
        phone: cleanedNumber,
        interest: "مكالمة صادرة يدوية",
        status: options?.status || "Manual",
      },
      startedAt: Date.now(),
      source: "manual",
      manualLogId,
    });
    setAgentStatus("Busy");
    setSipPhase("ringing");
    setCallNotes("");
    setManualDialNumber("");
  };

  const startManualCall = async (
    cleanedNumber: string,
    options?: {
      status?: string;
      redialNote?: string;
      existingLogId?: string;
      allowDialOnSaveError?: boolean;
    },
  ) => {
    await prepareForOutboundCall();

    const routedNumber = `8${cleanedNumber}`;
    const startedAt = new Date().toISOString();

    const { data, error } = await supabase
      .from("call_center_manual_calls")
      .insert({
        agent_username: agentProfile.username,
        agent_display_name: agentProfile.displayName,
        agent_extension: agentExtension || null,
        phone_number: cleanedNumber,
        routed_number: routedNumber,
        status: options?.status || "Dialed",
        notes: options?.redialNote || null,
        started_at: startedAt,
      })
      .select("*")
      .single();

    if (error) {
      console.warn("[Call Center EGY] Unable to save manual call log.", error);

      if (options?.allowDialOnSaveError && options.existingLogId) {
        beginActiveCallSession(cleanedNumber, routedNumber, options.existingLogId, {
          status: options.status,
          redialName: options.status === "Redial",
        });
        return true;
      }

      if (options?.allowDialOnSaveError) {
        beginActiveCallSession(cleanedNumber, routedNumber, `pending-${Date.now()}`, {
          status: options.status,
          redialName: options.status === "Redial",
        });
        return true;
      }

      return false;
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

    beginActiveCallSession(cleanedNumber, routedNumber, savedLog.id, {
      status: options?.status,
      redialName: options?.status === "Redial",
    });
    return true;
  };

  const handleHangupCall = () => {
    window.dispatchEvent(new Event("ops:sip-hangup"));
    setSipPhase("idle");
  };

  const resetCockpit = async () => {
    handleHangupCall();
    if (activeCall?.manualLogId && !activeCall.manualLogId.startsWith("pending-")) {
      const duration = Math.floor(
        ((activeCall.endedAt ?? Date.now()) - activeCall.startedAt) / 1000,
      );
      if (duration >= 0) {
        await persistCallDuration(activeCall.manualLogId, duration);
      }
      await persistNotes();
    }
    setActiveCall(null);
    setAgentStatus("Available");
    setSipPhase("idle");
    setWrapUpSecondsLeft(0);
    setCallNotes("");
  };

  const persistNotes = async () => {
    if (!activeCall?.manualLogId || !canSaveToActiveCall || activeCall.manualLogId.startsWith("pending-")) return;

    const trimmed = callNotes.trim();
    const { data, error } = await supabase
      .from("call_center_manual_calls")
      .update({ notes: trimmed || null })
      .eq("id", activeCall.manualLogId)
      .select("*")
      .single();

    if (error) {
      console.warn("[Call Center EGY] Unable to persist notes.", error);
      return;
    }

    setManualCallLogs((current) =>
      current.map((log) => (log.id === activeCall.manualLogId ? (data as ManualCallLog) : log)),
    );
  };

  const handleManualDial = async () => {
    const cleanedNumber = manualDialNumber.replace(/\D/g, "");
    if (!cleanedNumber || isSavingManualCall) return;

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
      console.warn("[Call Center EGY] Unable to check duplicate manual call.", duplicateCheckError);
      return;
    }

    if (existingLog) {
      setIsSavingManualCall(false);
      setDuplicateManualCall({
        phoneNumber: cleanedNumber,
        lastCall: existingLog as ManualCallLog,
      });
      return;
    }

    await startManualCall(cleanedNumber);
    setIsSavingManualCall(false);
  };

  const handleRedialDuplicate = async () => {
    if (!duplicateManualCall || isSavingManualCall) return;

    const { phoneNumber, lastCall } = duplicateManualCall;
    setDuplicateManualCall(null);
    setActiveCall(null);
    setWrapUpSecondsLeft(0);
    setIsSavingManualCall(true);

    const lastDate = new Date(lastCall.started_at).toLocaleString(locale, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    await startManualCall(phoneNumber, {
      status: "Redial",
      allowDialOnSaveError: true,
      existingLogId: lastCall.id,
      redialNote: isAr
        ? `إعادة اتصال — آخر تسجيل: ${lastDate} (${lastCall.disposition || lastCall.status})`
        : `Redial — last record: ${lastDate} (${lastCall.disposition || lastCall.status})`,
    });
    setIsSavingManualCall(false);
  };

  const handleRedialFromLog = async (log: ManualCallLog) => {
    if (isSavingManualCall || redialingLogId) return;
    if (activeCall && !activeCall.endedAt) return;

    setActiveCall(null);
    setWrapUpSecondsLeft(0);
    setRedialingLogId(log.id);
    setIsSavingManualCall(true);

    const lastDate = new Date(log.started_at).toLocaleString(locale, {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

    await startManualCall(log.phone_number, {
      status: "Redial",
      allowDialOnSaveError: true,
      existingLogId: log.id,
      redialNote: isAr
        ? `معاودة من السجل — ${lastDate}`
        : `Redial from history — ${lastDate}`,
    });

    setIsSavingManualCall(false);
    setRedialingLogId(null);
  };

  const saveDisposition = async (disposition: string) => {
    if (!activeCall || !canSaveToActiveCall) return;

    setIsSavingDisposition(disposition);
    try {
      if (activeCall.source === "manual" && activeCall.manualLogId && !activeCall.manualLogId.startsWith("pending-")) {
        const endedAt = activeCall.endedAt
          ? new Date(activeCall.endedAt).toISOString()
          : new Date().toISOString();
        const duration = Math.floor(
          ((activeCall.endedAt ?? Date.now()) - activeCall.startedAt) / 1000,
        );
        const { data, error } = await supabase
          .from("call_center_manual_calls")
          .update({
            status: "Completed",
            disposition,
            notes: callNotes.trim() || null,
            duration_seconds: duration,
            ended_at: endedAt,
          })
          .eq("id", activeCall.manualLogId)
          .select("*")
          .single();

        if (error) throw error;

        setManualCallLogs((current) =>
          current.map((log) => (log.id === activeCall.manualLogId ? (data as ManualCallLog) : log)),
        );
        if (successfulDispositions.has(disposition)) {
          setConnectedCalls((current) => current + 1);
        }
        setActiveCall(null);
        setAgentStatus("Available");
        setSipPhase("idle");
        setWrapUpSecondsLeft(0);
        setCallNotes("");
        return;
      }
    } catch (error) {
      console.warn("[Call Center EGY] save disposition failed", error);
    } finally {
      setIsSavingDisposition(null);
    }
  };

  const statusTone =
    agentStatus === "Available"
      ? "border-emerald-400/40 bg-emerald-50/10 text-emerald-100"
      : agentStatus === "Busy"
        ? "border-rose-400/40 bg-rose-50/10 text-rose-100"
        : "border-amber-400/40 bg-amber-50/10 text-amber-100";

  const statusLabel =
    agentStatus === "Available" ? t.available : agentStatus === "Busy" ? t.busy : t.wrapUp;

  const metrics = [
    {
      label: t.callsToday,
      hint: t.callsTodayHint,
      value: callsMadeToday,
      icon: PhoneCall,
      tone: "from-emerald-500/20 to-teal-600/10",
      iconColor: "text-emerald-300",
    },
    {
      label: t.registeredToday,
      hint: t.registeredTodayHint,
      value: dailyRegisteredCalls,
      icon: CalendarDays,
      tone: "from-sky-500/20 to-cyan-600/10",
      iconColor: "text-sky-300",
    },
    {
      label: t.connectRatio,
      hint: t.connectRatioHint,
      value: `${connectedRatio}%`,
      icon: Signal,
      tone: "from-violet-500/20 to-indigo-600/10",
      iconColor: "text-violet-300",
    },
  ];

  const logDayLabel = new Date(`${manualLogDate}T00:00:00`).toLocaleDateString(locale, {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="min-h-screen space-y-5 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      {duplicateManualCall && (
        <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-[#0a2820]/90 p-4 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-[2rem] border border-amber-300/30 bg-gradient-to-b from-[#0f3d32] to-[#0a2820] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.45)]">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-300/35 bg-amber-500/15 text-amber-200">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-amber-200/90">
                    {t.duplicateTitle}
                  </p>
                  <h2 className="mt-1 text-xl font-black text-white">
                    {t.duplicateHeading}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateManualCall(null)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-300 transition hover:border-rose-300/35 hover:bg-rose-500/10 hover:text-rose-100"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-sm leading-7 text-slate-200">
                {isAr ? "الرقم" : "Number"}{" "}
                <span className="font-mono font-black text-amber-100">
                  {duplicateManualCall.phoneNumber}
                </span>{" "}
                {t.duplicateBody}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                  <p className="text-xs text-slate-400">{t.lastCallDate}</p>
                  <p className="mt-1 text-sm font-bold text-white">
                    {new Date(duplicateManualCall.lastCall.started_at).toLocaleString(locale, {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-black/20 px-4 py-3">
                  <p className="text-xs text-slate-400">{t.lastResult}</p>
                  <p className="mt-1 text-sm font-bold text-white">
                    {duplicateManualCall.lastCall.disposition || duplicateManualCall.lastCall.status}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleRedialDuplicate()}
                disabled={isSavingManualCall}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/20 px-4 py-3 text-sm font-black text-emerald-50 transition hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSavingManualCall ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneForwarded className="h-4 w-4" />
                )}
                {t.callAgain}
              </button>
              <button
                type="button"
                onClick={() => setDuplicateManualCall(null)}
                className="inline-flex items-center justify-center rounded-2xl border border-white/15 bg-white/[0.05] px-4 py-3 text-sm font-bold text-slate-200 transition hover:bg-white/10"
              >
                {t.closeViewHistory}
              </button>
            </div>
          </div>
        </div>
      )}

      <section className="relative overflow-hidden rounded-[1.75rem] border border-emerald-400/20 bg-gradient-to-br from-[#0c3d32] via-[#0a3028] to-[#071f1a] p-6 shadow-[0_20px_60px_rgba(0,0,0,0.35)]">
        <div className="pointer-events-none absolute -left-16 -top-16 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-teal-300/10 blur-3xl" />

        <div className="relative grid gap-6 xl:grid-cols-[1fr_320px] xl:items-center">
          <div className="flex items-start gap-4">
            <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-white/10 shadow-lg">
              <Image
                src="/Logos/Sanad.jpg"
                alt="مؤسسة تطبيق سند"
                fill
                className="object-cover"
                priority
              />
            </div>
            <div>
              <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
                <Heart className="h-3.5 w-3.5 fill-emerald-300 text-emerald-300" />
                {t.orgBadge}
              </p>
              <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl">
                {t.pageTitle}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-7 text-emerald-50/80">
                {t.pageDesc}
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/10 bg-black/20 p-4 backdrop-blur-sm">
              <p className="text-xs text-emerald-200/70">{t.currentAgent}</p>
              <div className="mt-2 flex items-center gap-2 text-lg font-black text-white">
                <UserRound className="h-5 w-5 text-emerald-300" />
                {agentProfile.displayName}
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${statusTone}`}>
              <p className="text-xs opacity-80">{t.agentStatus}</p>
              <select
                value={agentStatus}
                onChange={(event) => setAgentStatus(event.target.value as AgentStatus)}
                className="mt-2 w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm font-bold text-white outline-none"
              >
                <option value="Available">{t.available}</option>
                <option value="Busy">{t.busy}</option>
                <option value="Wrap-up">{t.wrapUp}</option>
              </select>
              <p className="mt-1 text-[11px] opacity-70">{statusLabel}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <div
              key={metric.label}
              className={`rounded-2xl border border-white/10 bg-gradient-to-br ${metric.tone} p-5 shadow-lg`}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-white">{metric.label}</span>
                <Icon className={`h-5 w-5 ${metric.iconColor}`} />
              </div>
              <p className="mt-4 text-4xl font-black tracking-tight text-white">
                {metric.value}
              </p>
              <p className="mt-2 text-xs leading-5 text-slate-300/90">{metric.hint}</p>
              <span className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-500/10 px-3 py-1 text-[11px] text-emerald-100">
                <CircleDot className="h-3 w-3 fill-emerald-300" />
                {t.live}
              </span>
            </div>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="rounded-[1.5rem] border border-white/10 bg-[#0a2820]/90 p-5 shadow-lg">
          <div className="rounded-[1.25rem] border border-emerald-300/15 bg-black/20 p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-emerald-300/80">{t.callLog}</p>
                <h3 className="mt-1 text-xl font-black text-white">{t.savedCalls}</h3>
                <p className="mt-1 text-xs text-slate-400">
                  {manualLogSearch.replace(/\D/g, "")
                    ? t.searchAllHistory
                    : t.logForDay(logDayLabel)}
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
                  {t.historyDate}
                </span>
                <input
                  type="date"
                  value={manualLogDate}
                  onChange={(event) => setManualLogDate(event.target.value || getDateInputValue())}
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#071f1a] px-3 text-sm font-bold text-slate-100 outline-none transition focus:border-emerald-300/45"
                />
              </label>

              <label className="block">
                <span className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-300">
                  <Search className="h-3.5 w-3.5 text-sky-300" />
                  {t.searchNumber}
                </span>
                <div className="flex gap-2">
                  <input
                    value={manualLogSearch}
                    onChange={(event) => setManualLogSearch(event.target.value)}
                    placeholder={t.searchPlaceholder}
                    inputMode="tel"
                    className="h-11 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#071f1a] px-3 font-mono text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-sky-300/45"
                  />
                  {manualLogSearch && (
                    <button
                      type="button"
                      onClick={() => setManualLogSearch("")}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/30 text-slate-300 transition hover:border-sky-300/35 hover:text-sky-100"
                      aria-label={t.clearSearch}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </label>
            </div>

            <div className="max-h-[520px] space-y-3 overflow-y-auto pr-1">
              {!isLoadingManualLogs && manualCallLogs.length === 0 && (
                <div className="rounded-2xl border border-dashed border-emerald-300/20 bg-black/20 p-7 text-center text-sm text-slate-400">
                  {manualLogSearch.replace(/\D/g, "") ? t.noMatch : t.noCallsToday}
                </div>
              )}

              {manualCallLogs.map((log) => {
                const logDuration = getLogDurationSeconds(log);
                const isRedialingThis = redialingLogId === log.id;

                return (
                <div
                  key={log.id}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-emerald-300/30 hover:bg-white/[0.05]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-lg font-black text-white" dir="ltr">
                        {log.phone_number}
                      </p>
                      <p className="mt-1 text-xs text-slate-400" dir="ltr">
                        {t.viaExt(log.routed_number, log.agent_extension || "-")}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-sky-300/25 bg-sky-500/10 px-2.5 py-1 text-[11px] font-bold text-sky-100">
                      {log.disposition || log.status}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-[1fr_auto] gap-2 text-xs text-slate-300">
                    <span className="rounded-xl border border-white/10 bg-black/25 px-3 py-2">
                      {new Date(log.started_at).toLocaleString(locale, {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    <span
                      className="inline-flex min-w-[5.5rem] items-center justify-center gap-1.5 rounded-xl border border-emerald-300/25 bg-emerald-500/10 px-3 py-2 font-mono text-sm font-bold text-emerald-100"
                      dir="ltr"
                      title={t.duration}
                    >
                      <Clock3 className="h-3.5 w-3.5 shrink-0" />
                      {logDuration === null ? "--:--" : formatDuration(logDuration)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRedialFromLog(log)}
                    disabled={isLiveCallBlocking || isSavingManualCall}
                    className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300/35 bg-emerald-500/15 px-3 py-2.5 text-xs font-black text-emerald-50 transition hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {isRedialingThis ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <PhoneForwarded className="h-4 w-4" />
                    )}
                    {isRedialingThis ? t.redialing : t.redial}
                  </button>

                  {log.notes && (
                    <p className="mt-3 line-clamp-2 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs leading-5 text-slate-300">
                      {log.notes}
                    </p>
                  )}
                </div>
              );
              })}
            </div>
          </div>
        </div>

        <aside className="rounded-[1.5rem] border border-emerald-300/20 bg-[#0a2820]/95 p-5 shadow-lg">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-emerald-300/80">{t.callControl}</p>
              <h2 className="mt-1 text-xl font-black text-white">{t.agentPanel}</h2>
            </div>
            <Headphones className="h-6 w-6 text-emerald-300" />
          </div>

          <label className="mb-4 block rounded-2xl border border-emerald-300/25 bg-black/20 p-4">
            <span className="text-xs text-emerald-200/80">{t.directDial}</span>
            <div className="mt-2 flex gap-2">
              <input
                value={manualDialNumber}
                onChange={(event) => setManualDialNumber(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleManualDial();
                  }
                }}
                placeholder="01xxxxxxxxx"
                inputMode="tel"
                disabled={isLiveCallBlocking}
                className="min-w-0 flex-1 rounded-xl border border-emerald-300/20 bg-[#071f1a] px-3 py-2.5 font-mono text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-emerald-300/50 disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => void handleManualDial()}
                disabled={
                  !manualDialNumber.replace(/\D/g, "") ||
                  isSavingManualCall ||
                  isLiveCallBlocking
                }
                className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-300/40 bg-emerald-500/25 px-4 text-sm font-black text-white transition hover:bg-emerald-500/35 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSavingManualCall ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneCall className="h-4 w-4" />
                )}
                {isSavingManualCall ? t.saving : t.dial}
              </button>
            </div>
            <p className="mt-2 text-[11px] text-emerald-200/60">{t.prefixHint}</p>
          </label>

          <div className="rounded-2xl border border-white/10 bg-black/20 p-4">
            <p className="text-xs text-slate-400">{t.currentCall}</p>
            <h3 className="mt-2 text-lg font-black text-white">
              {activeCall ? activeCall.lead.name : t.noActiveCall}
            </h3>
            {activeCall?.lead.phone && (
              <p className="mt-1 font-mono text-sm text-emerald-200" dir="ltr">
                {activeCall.lead.phone}
              </p>
            )}
            <p className="mt-2 text-xs text-slate-400" dir="ltr">
              {t.extLabel(agentExtension)}
            </p>

            {sipPhase === "ringing" && (
              <p className="mt-3 rounded-xl border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-100">
                {t.calling}
              </p>
            )}
            {sipPhase === "active" && (
              <p className="mt-3 rounded-xl border border-emerald-300/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100">
                {t.connected}
              </p>
            )}
            {activeCall?.endedAt && wrapUpSecondsLeft > 0 && (
              <p className="mt-3 rounded-xl border border-sky-300/25 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-100">
                {t.wrapUpRemaining(wrapUpSecondsLeft)}
              </p>
            )}

            <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-300/20 bg-emerald-500/10 px-4 py-3">
              <span className="inline-flex items-center gap-2 text-sm text-emerald-100">
                <Clock3 className="h-4 w-4" />
                {t.duration}
              </span>
              <span className="font-mono text-2xl font-black text-white" dir="ltr">
                {formatDuration(elapsedSeconds)}
              </span>
            </div>

            {canHangUp && (
              <button
                type="button"
                onClick={handleHangupCall}
                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-300/40 bg-rose-500/20 px-4 py-3 text-sm font-black text-rose-50 transition hover:bg-rose-500/30"
              >
                <PhoneOff className="h-4 w-4" />
                {t.hangUp}
              </button>
            )}
          </div>

          <label className="mt-4 block">
            <span className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-slate-200">
              <MessageSquareText className="h-4 w-4 text-sky-300" />
              {t.callNotes}
            </span>
            <textarea
              value={callNotes}
              onChange={(event) => setCallNotes(event.target.value)}
              onBlur={() => void persistNotes()}
              disabled={!canSaveToActiveCall}
              placeholder={t.notesPlaceholder}
              className="min-h-28 w-full resize-none rounded-xl border border-white/10 bg-[#071f1a] p-4 text-sm text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-emerald-300/45 disabled:cursor-not-allowed disabled:opacity-45"
            />
          </label>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {dispositions.map((disposition) => (
              <button
                key={disposition.key}
                type="button"
                onClick={() => void saveDisposition(disposition.key)}
                disabled={!canSaveToActiveCall || Boolean(isSavingDisposition)}
                className="rounded-xl border border-white/10 bg-black/25 px-3 py-3 text-xs font-bold text-slate-200 transition hover:border-emerald-300/35 hover:bg-emerald-500/10 hover:text-emerald-100 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSavingDisposition === disposition.key ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {t.savingDisposition}
                  </span>
                ) : (
                  isAr ? disposition.ar : disposition.en
                )}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void resetCockpit()}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300/30 bg-amber-500/10 px-4 py-3 text-sm font-bold text-amber-100 transition hover:bg-amber-500/20"
          >
            <TimerReset className="h-4 w-4" />
            {t.endReset}
          </button>
        </aside>
      </section>
    </div>
  );
}
