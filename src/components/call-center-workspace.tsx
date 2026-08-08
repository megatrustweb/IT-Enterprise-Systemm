"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  BadgeDollarSign,
  BellRing,
  CalendarDays,
  CircleDot,
  Clock3,
  Headphones,
  Heart,
  Loader2,
  MessageSquareText,
  MessageCircle,
  PhoneCall,
  PhoneForwarded,
  PhoneOff,
  Search,
  Signal,
  ShieldAlert,
  TimerReset,
  X,
} from "lucide-react";
import {
  resolveCallCenterAgentProfile,
  type CallCenterAgentProfile,
} from "@/lib/call-center-agents";
import { useLanguage } from "@/context/LanguageContext";
import {
  countManualCallsForDay,
  createManualCallLog,
  fetchManualCallLogs,
  findLatestManualCallByPhone,
  patchManualCallLog,
} from "@/lib/call-center-manual-calls-client";
import {
  resolveWhatsAppCustomerName,
  sendWhatsAppAfterCall,
} from "@/lib/whatsappClient";
import { canSendWhatsAppToPhone } from "@/lib/whatsappPhoneUtils";
import { ManualWhatsAppBox } from "@/components/ManualWhatsAppBox";
import { WhatsAppHistoryPanel } from "@/components/WhatsAppHistoryPanel";
import { AgentLeadsPanel } from "@/components/AgentLeadsPanel";
import { AgentViewSwitcher } from "@/components/agent-view-switcher";
import { PRODUCT_CATALOG, findProduct } from "@/lib/product-catalog";
import { scopedCallCenterStorageKey, type CallCenterBrand } from "@/lib/call-center-workspaces";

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
  source: "crm" | "manual" | "inbound";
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

type CallMeBackReminder = {
  id: string;
  phoneNumber: string;
  manualLogId: string | null;
  remindAt: number;
  snoozeMinutes: number;
  agentUsername: string;
  notes: string | null;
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
const MIN_CONNECTED_SECONDS = 3;
const SESSION_STATS_KEY = "call-center-egy-session-stats";
const CALL_ME_BACK_STORAGE_KEY = "call-center-egy-call-me-back";
const CALL_BACK_LATER_DISPOSITION = "Call Back Later";
const INITIAL_CALL_ME_BACK_MINUTES = 10;
const INBOUND_ROUTE_PREFIX = "IN:";
type CallLogDirectionFilter = "all" | "inbound" | "outbound" | "whatsapp" | "leads";

type SessionCallStats = {
  date: string;
  callsMadeToday: number;
  connectedCalls: number;
};

function getSessionStatsKey(username: string) {
  return `${SESSION_STATS_KEY}:${username}:${getDateInputValue()}`;
}

function loadSessionCallStats(username: string): SessionCallStats {
  const empty = { date: getDateInputValue(), callsMadeToday: 0, connectedCalls: 0 };
  if (!username || typeof window === "undefined") return empty;

  try {
    const raw = window.sessionStorage.getItem(getSessionStatsKey(username));
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as SessionCallStats;
    if (parsed.date !== getDateInputValue()) return empty;
    return {
      date: parsed.date,
      callsMadeToday: Number(parsed.callsMadeToday) || 0,
      connectedCalls: Number(parsed.connectedCalls) || 0,
    };
  } catch {
    return empty;
  }
}

function saveSessionCallStats(username: string, stats: Omit<SessionCallStats, "date">) {
  if (!username || typeof window === "undefined") return;

  const payload: SessionCallStats = {
    date: getDateInputValue(),
    callsMadeToday: stats.callsMadeToday,
    connectedCalls: stats.connectedCalls,
  };
  window.sessionStorage.setItem(getSessionStatsKey(username), JSON.stringify(payload));
}

function getCallMeBackStorageKey(username: string) {
  return `${CALL_ME_BACK_STORAGE_KEY}:${username}`;
}

function loadCallMeBackReminders(username: string): CallMeBackReminder[] {
  if (!username || typeof window === "undefined") return [];

  try {
    const raw = window.localStorage.getItem(getCallMeBackStorageKey(username));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CallMeBackReminder[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCallMeBackReminders(username: string, reminders: CallMeBackReminder[]) {
  if (!username || typeof window === "undefined") return;
  window.localStorage.setItem(getCallMeBackStorageKey(username), JSON.stringify(reminders));
}

function upsertCallMeBackReminder(username: string, reminder: CallMeBackReminder) {
  const next = loadCallMeBackReminders(username).filter(
    (item) => item.phoneNumber !== reminder.phoneNumber,
  );
  next.push(reminder);
  saveCallMeBackReminders(username, next);
}

function removeCallMeBackReminder(username: string, reminderId: string) {
  const next = loadCallMeBackReminders(username).filter((item) => item.id !== reminderId);
  saveCallMeBackReminders(username, next);
}

function updateCallMeBackReminder(username: string, reminder: CallMeBackReminder) {
  const next = loadCallMeBackReminders(username).map((item) =>
    item.id === reminder.id ? reminder : item,
  );
  saveCallMeBackReminders(username, next);
}

function getDueCallMeBackReminder(username: string): CallMeBackReminder | null {
  const due = loadCallMeBackReminders(username)
    .filter((item) => item.remindAt <= Date.now())
    .sort((a, b) => a.remindAt - b.remindAt);
  return due[0] ?? null;
}

function createCallMeBackReminder(input: {
  phoneNumber: string;
  manualLogId: string | null;
  agentUsername: string;
  notes: string | null;
}): CallMeBackReminder {
  return {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `cmb-${Date.now()}`,
    phoneNumber: input.phoneNumber,
    manualLogId: input.manualLogId,
    remindAt: Date.now() + INITIAL_CALL_ME_BACK_MINUTES * 60_000,
    snoozeMinutes: INITIAL_CALL_ME_BACK_MINUTES,
    agentUsername: input.agentUsername,
    notes: input.notes,
  };
}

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
    duplicateNumber: "الرقم",
    closeLabel: "إغلاق",
    logoAlt: "مؤسسة تطبيق سند",
    phonePlaceholder: "01xxxxxxxxx",
    leadCity: "مصر",
    leadInterest: "مكالمة صادرة يدوية",
    callTag: (n: string) => `مكالمة ${n}`,
    statusUnknown: "غير محدد",
    statusDialed: "تم الاتصال",
    statusRedial: "إعادة اتصال",
    statusCompleted: "مكتمل",
    redialFromHistory: (d: string) => `معاودة من السجل — ${d}`,
    redialDuplicate: (d: string, r: string) => `إعادة اتصال — آخر تسجيل: ${d} (${r})`,
    lastCallDate: "تاريخ آخر مكالمة",
    lastResult: "آخر نتيجة",
    callAgain: "اتصال مرة أخرى",
    closeViewHistory: "إغلاق وعرض السجل",
    orgBadge: "مؤسسة تطبيق سند — مركز الاتصال",
    pageTitle: "لوحة تسجيل المكالمات",
    pageDesc: "منصة بسيطة وواضحة لفريق سند لتسجيل مكالمات التبرع والمتابعة، مع حفظ السجل اليومي ومنع التكرار غير المقصود.",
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
    connectRatioHint: "نسبة المكالمات التي تم الرد عليها من محاولات الاتصال في هذه الجلسة",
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
    recordSaleTitle: "تم البيع؟ سجّل المبلغ",
    saleAmountPlaceholder: "قيمة البيع",
    recordSaleButton: "💰 تسجيل البيع في الـ CRM",
    recordingSale: "جاري تسجيل البيع",
    saleInvalidAmount: "اكتب مبلغ صحيح أكبر من صفر.",
    saleFailed: "تعذّر تسجيل البيع في الـ CRM",
    endReset: "إنهاء / إعادة ضبط",
    savingDisposition: "جاري الحفظ",
    hangUp: "إنهاء المكالمة",
    calling: "جاري الاتصال...",
    connected: "المكالمة متصلة",
    wrapUpRemaining: (s: number) => `متبقي ${s} ثانية لتسجيل النتيجة`,
    useCockpitDial: "استخدم لوحة الوكيل للاتصال.",
    callMeBackTitle: "تذكير معاودة الاتصال",
    callMeBackHeading: "حان وقت معاودة الاتصال",
    callMeBackBody: "الرقم التالي مسجّل للمعاودة:",
    callMeBackCallNow: "اتصال الآن",
    callMeBackCancel: "إلغاء التذكير",
    callMeBackSnooze: (minutes: number) => `تأجيل ${minutes} دقيقة`,
    callMeBackScheduled: (minutes: number) => `سيظهر التذكير بعد ${minutes} دقيقة`,
    callMeBackRedialNote: "معاودة اتصال — تذكير المعاودة",
    inboundBadge: "واردة",
    outboundBadge: "صادرة",
    filterAllCalls: "كل المكالمات",
    filterInboundCalls: "المكالمات الواردة",
    filterOutboundCalls: "المكالمات الصادرة",
    inboundCallName: "مكالمة واردة",
    inboundMotivation: "متسيبش الخير يضيع من إيدك.. مكالمة واحدة قد تغير حياة إنسان",
    inboundDonorCaller: "متبرع جديد",
    inboundDonorLogTitle: "متبرع لمؤسسة تطبيق سند",
    callerLabel: "المتصل",
    whatsAppAutoStatus:
      "سيتم إرسال متابعة الواتساب تلقائياً بعد المكالمات التي تم الرد عليها.",
    filterWhatsApp: "واتساب",
    filterLeads: "ليدز CRM",
    whatsAppHistoryTitle: "محادثات الواتساب",
    whatsAppHistorySubtitle: "اضغط على الرقم لعرض كل الرسائل المرسلة والمستلمة",
    whatsAppSearchHistory: "بحث في محادثات الواتساب بالرقم",
    whatsAppLogForDay: (d: string) => `محادثات واتساب يوم ${d}`,
    whatsAppNoConversations: "لا توجد محادثات واتساب في هذا اليوم.",
    whatsAppNoMessages: "لا توجد رسائل في هذه المحادثة.",
    whatsAppLoadFailed: "تعذر تحميل سجل الواتساب.",
    whatsAppInbound: "واردة",
    whatsAppOutbound: "صادرة",
    whatsAppMessagesCount: (n: number) => `${n} رسالة`,
    whatsAppLastActivity: "آخر نشاط",
    whatsAppConversationTitle: "سجل المحادثة",
    whatsAppIdLabel: "WhatsApp ID",
    whatsAppClose: "إغلاق",
    whatsAppReplyPlaceholder: "اكتب رسالتك هنا...",
    whatsAppReplyLabel: "رسالتك",
    whatsAppSendReply: "إرسال",
    whatsAppSending: "جاري الإرسال...",
    whatsAppReplyFailed: "فشل إرسال الرسالة",
    whatsAppAttachFile: "إرفاق ملف",
    whatsAppRemoveAttachment: "إزالة المرفق",
    whatsAppMediaUnsupported:
      "نوع الملف غير مدعوم. يُسمح بالصور (JPG, PNG, WebP, GIF) وPDF وWord وExcel وTXT.",
    whatsAppMediaTooLarge: "حجم الملف أكبر من 16MB — الحد الأقصى المسموح به في واتساب.",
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
    duplicateNumber: "Number",
    closeLabel: "Close",
    logoAlt: "Sanad Application Foundation",
    phonePlaceholder: "01xxxxxxxxx",
    leadCity: "Egypt",
    leadInterest: "Manual outbound call",
    callTag: (n: string) => `Call ${n}`,
    statusUnknown: "Unknown",
    statusDialed: "Dialed",
    statusRedial: "Redial",
    statusCompleted: "Completed",
    redialFromHistory: (d: string) => `Redial from history — ${d}`,
    redialDuplicate: (d: string, r: string) => `Redial — last record: ${d} (${r})`,
    lastCallDate: "Last call date",
    lastResult: "Last result",
    callAgain: "Call Again",
    closeViewHistory: "Close & View History",
    orgBadge: "Sanad Application Foundation — Call Center",
    pageTitle: "Call Registration Console",
    pageDesc: "A clear workspace for Sanad agents to register donation calls, track daily history, and prevent accidental duplicates.",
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
    connectRatioHint: "Answered calls out of session dials today",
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
    recordSaleTitle: "Made a sale? Record the amount",
    saleAmountPlaceholder: "Sale amount",
    recordSaleButton: "💰 Record sale in CRM",
    recordingSale: "Recording sale",
    saleInvalidAmount: "Enter a valid amount greater than zero.",
    saleFailed: "Could not record the sale in CRM",
    endReset: "End / Reset",
    savingDisposition: "Saving",
    hangUp: "Hang Up",
    calling: "Calling...",
    connected: "Call connected",
    wrapUpRemaining: (s: number) => `${s}s left to save result`,
    useCockpitDial: "Use the Agent Cockpit to dial.",
    callMeBackTitle: "Call Me Back Reminder",
    callMeBackHeading: "Time to call back",
    callMeBackBody: "This number is scheduled for a callback:",
    callMeBackCallNow: "Call Now",
    callMeBackCancel: "Cancel Reminder",
    callMeBackSnooze: (minutes: number) => `Snooze ${minutes} min`,
    callMeBackScheduled: (minutes: number) => `Reminder scheduled in ${minutes} minutes`,
    callMeBackRedialNote: "Callback — Call Me Back reminder",
    inboundBadge: "Inbound",
    outboundBadge: "Outbound",
    filterAllCalls: "All Calls",
    filterInboundCalls: "Inbound Calls",
    filterOutboundCalls: "Outbound Calls",
    inboundCallName: "Inbound Call",
    inboundMotivation: "Don't let charity slip away.. one call can change a life",
    inboundDonorCaller: "New Donor",
    inboundDonorLogTitle: "Donor — Sanad Application Foundation",
    callerLabel: "Caller",
    whatsAppAutoStatus:
      "WhatsApp follow-up will be sent automatically after answered calls.",
    filterWhatsApp: "WhatsApp",
    filterLeads: "CRM Leads",
    whatsAppHistoryTitle: "WhatsApp Conversations",
    whatsAppHistorySubtitle: "Click a number to view all sent and received messages",
    whatsAppSearchHistory: "Searching WhatsApp history by number",
    whatsAppLogForDay: (d: string) => `WhatsApp conversations for ${d}`,
    whatsAppNoConversations: "No WhatsApp conversations for this date.",
    whatsAppNoMessages: "No messages in this conversation.",
    whatsAppLoadFailed: "Could not load WhatsApp history.",
    whatsAppInbound: "Inbound",
    whatsAppOutbound: "Outbound",
    whatsAppMessagesCount: (n: number) => `${n} msg${n === 1 ? "" : "s"}`,
    whatsAppLastActivity: "Last activity",
    whatsAppConversationTitle: "Conversation History",
    whatsAppIdLabel: "WhatsApp ID",
    whatsAppClose: "Close",
    whatsAppReplyPlaceholder: "Type your message here...",
    whatsAppReplyLabel: "Your message",
    whatsAppSendReply: "Send",
    whatsAppSending: "Sending...",
    whatsAppReplyFailed: "Failed to send message",
    whatsAppAttachFile: "Attach file",
    whatsAppRemoveAttachment: "Remove attachment",
    whatsAppMediaUnsupported:
      "Unsupported file type. Allowed: images (JPG, PNG, WebP, GIF), PDF, Word, Excel, TXT.",
    whatsAppMediaTooLarge: "File exceeds 16MB — WhatsApp maximum allowed size.",
  },
} as const;

const dispositionDbLabels: Record<string, { ar: string; en: string }> = {
  Interested: { ar: "مهتم", en: "Interested" },
  "No Answer": { ar: "لا رد", en: "No Answer" },
  Busy: { ar: "مشغول", en: "Busy" },
  "Call Back Later": { ar: "معاودة لاحقاً", en: "Call Back Later" },
  Handled: { ar: "تمت المعالجة", en: "Handled" },
  Dialed: { ar: "تم الاتصال", en: "Dialed" },
  Redial: { ar: "إعادة اتصال", en: "Redial" },
  Inbound: { ar: "مكالمة واردة", en: "Inbound" },
  Completed: { ar: "مكتمل", en: "Completed" },
};

function formatDispositionLabel(value: string | null, isAr: boolean) {
  if (!value) return isAr ? pageCopy.ar.statusUnknown : pageCopy.en.statusUnknown;
  const label = dispositionDbLabels[value];
  return label ? (isAr ? label.ar : label.en) : value;
}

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

function isValidWhatsAppPhone(phone: string) {
  return canSendWhatsAppToPhone(phone);
}

function isInboundCallLog(log: ManualCallLog) {
  return log.routed_number.startsWith(INBOUND_ROUTE_PREFIX);
}

function isOutboundCallLog(log: ManualCallLog) {
  return !isInboundCallLog(log);
}

function getInboundCallerExt(log: ManualCallLog) {
  if (log.routed_number.startsWith(INBOUND_ROUTE_PREFIX)) {
    return log.routed_number.slice(INBOUND_ROUTE_PREFIX.length);
  }
  return log.phone_number;
}

function isEgyptianMobileNumber(value: string) {
  const digits = value.replace(/\D/g, "");
  return /^01\d{8,9}$/.test(digits);
}

type ProductTheme = "sanad" | "birdie" | "melsya";

// Per-product visual identity (colours come from --b/--c CSS vars via data-brand).
const PRODUCT_THEME: Record<
  ProductTheme,
  {
    logo: string;
    logoAlt: string;
    orgBadge: { ar: string; en: string };
    pageTitle: { ar: string; en: string };
    subtitle: { ar: string; en: string };
    currencyCode: string;
    currencySymbol: { ar: string; en: string };
  }
> = {
  sanad: {
    logo: "/Logos/Sanad.jpg",
    logoAlt: "Sanad Application Foundation",
    orgBadge: { ar: "مؤسسة سند التطبيقية — كول سنتر", en: "Sanad Application Foundation — Call Center" },
    pageTitle: { ar: "لوحة تسجيل المكالمات", en: "Call Registration Console" },
    subtitle: {
      ar: "مساحة واضحة لموظفي سند لتسجيل مكالمات التبرعات ومتابعة السجل اليومي.",
      en: "A clear workspace for Sanad agents to register donation calls and track daily history.",
    },
    currencyCode: "EGP",
    currencySymbol: { ar: "ج.م", en: "EGP" },
  },
  birdie: {
    logo: "/Logos/Birdie.jpg",
    logoAlt: "Birdie 4G",
    orgBadge: { ar: "بيردي 4G — كول سنتر المبيعات", en: "Birdie 4G — Sales Call Center" },
    pageTitle: { ar: "مركز مكالمات بيردي", en: "Birdie Call Center" },
    subtitle: {
      ar: "عين من السماء 🦅 — مبيعات ومتابعة كاميرات بيردي للسيارات.",
      en: "An eye from the sky 🦅 — Birdie dash-cam sales & follow-up.",
    },
    currencyCode: "SAR",
    currencySymbol: { ar: "ر.س", en: "SAR" },
  },
  melsya: {
    logo: "/Logos/Melsya.jpg",
    logoAlt: "Melsya",
    orgBadge: { ar: "ميلسيا — مركز خدمة العملاء", en: "Melsya — Customer Care" },
    pageTitle: { ar: "مركز مكالمات ميلسيا", en: "Melsya Call Center" },
    subtitle: {
      ar: "سرّ جمالك في بيتك 💜 — مبيعات وخدمة عملاء ميلسيا.",
      en: "Your beauty secret at home 💜 — Melsya sales & customer care.",
    },
    // Melsya is a KSA product (same Saudi line/team as Birdie) → Saudi Riyal.
    currencyCode: "SAR",
    currencySymbol: { ar: "ر.س", en: "SAR" },
  },
};

type CallCenterWorkspaceProps = {
  brand?: CallCenterBrand;
  dialPrefix?: string;
  callsPath?: string;
  theme?: ProductTheme;
};

export function CallCenterWorkspace({
  brand = "sanad",
  dialPrefix = "8",
  callsPath = "/dashboard/call-center-egy",
  theme = "sanad",
}: CallCenterWorkspaceProps = {}) {
  const CALL_CENTER_BRAND = brand;
  const product = PRODUCT_THEME[theme];
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = pageCopy[language];
  const locale = isAr ? "ar-EG" : "en-GB";

  const [agentProfile, setAgentProfile] =
    useState<CallCenterAgentProfile>(defaultAgentProfile);
  const [agentExtension, setAgentExtension] = useState(defaultAgentProfile.extension);
  const [manualDialNumber, setManualDialNumber] = useState("");
  // "Don't annoy the customer" 7-day cooldown popup (sales brands only).
  const [cooldownModal, setCooldownModal] = useState<{
    open: boolean;
    phone: string;
    lastCallAt: string | null;
    allowedAt: string | null;
    agentName: string | null;
  }>({ open: false, phone: "", lastCallAt: null, allowedAt: null, agentName: null });
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("Available");
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callNotes, setCallNotes] = useState("");
  const [saleAmount, setSaleAmount] = useState("");
  const [saleProduct, setSaleProduct] = useState("");
  const [isRecordingSale, setIsRecordingSale] = useState(false);
  const [saleError, setSaleError] = useState("");
  const [callsMadeToday, setCallsMadeToday] = useState(0);
  const [connectedCalls, setConnectedCalls] = useState(0);
  const [isSavingDisposition, setIsSavingDisposition] = useState<string | null>(null);
  const [manualCallLogs, setManualCallLogs] = useState<ManualCallLog[]>([]);
  const [isLoadingManualLogs, setIsLoadingManualLogs] = useState(false);
  const [isSavingManualCall, setIsSavingManualCall] = useState(false);
  const [manualLogDate, setManualLogDate] = useState(() => getDateInputValue());
  const [manualLogSearch, setManualLogSearch] = useState("");
  const [logDirectionFilter, setLogDirectionFilter] = useState<CallLogDirectionFilter>("all");
  const [whatsAppConversationCount, setWhatsAppConversationCount] = useState(0);
  const [duplicateManualCall, setDuplicateManualCall] = useState<DuplicateManualCall | null>(null);
  const [dailyRegisteredCalls, setDailyRegisteredCalls] = useState(0);
  const [redialingLogId, setRedialingLogId] = useState<string | null>(null);
  const [sipPhase, setSipPhase] = useState<SipPhase>("idle");
  const [wrapUpSecondsLeft, setWrapUpSecondsLeft] = useState(0);
  const [activeCallMeBackReminder, setActiveCallMeBackReminder] =
    useState<CallMeBackReminder | null>(null);
  const [isCallMeBackDialing, setIsCallMeBackDialing] = useState(false);
  const [dbSaveError, setDbSaveError] = useState<string | null>(null);
  const currentCallConnectedRef = useRef(false);
  // When the current call was ANSWERED (SIP became active), for talk-time math.
  const answeredAtRef = useRef<number | null>(null);
  // Guards a single lead-queue outcome dispatch per call.
  const outcomeDispatchedRef = useRef<string | null>(null);
  const inboundSessionLogIdRef = useRef<string | null>(null);
  const whatsappSentForCallRef = useRef<Record<string, boolean>>({});
  const lastActiveCallForWhatsAppRef = useRef<ActiveCall | null>(null);
  const activeCallRef = useRef<ActiveCall | null>(null);
  const sipPhaseRef = useRef<SipPhase>("idle");

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    sipPhaseRef.current = sipPhase;
  }, [sipPhase]);

  const markCurrentCallConnected = () => {
    if (currentCallConnectedRef.current) return;
    currentCallConnectedRef.current = true;
    answeredAtRef.current = Date.now();
    setConnectedCalls((current) => current + 1);
  };

  const resetCurrentCallConnectionFlag = () => {
    currentCallConnectedRef.current = false;
    answeredAtRef.current = null;
  };

  // When a call ends, tell the CRM-Leads queue how it went (once per call): a real
  // conversation (answered ≥ 50s) completes the lead; a miss (unanswered / short)
  // sends it to the bottom of the queue. The queue panel listens for this.
  useEffect(() => {
    if (!activeCall?.endedAt) return;
    const key = String(activeCall.manualLogId || activeCall.startedAt);
    if (outcomeDispatchedRef.current === key) return;
    outcomeDispatchedRef.current = key;
    const phone = String(activeCall.lead?.phone || "").replace(/\D/g, "");
    if (!phone) return;
    const answered = currentCallConnectedRef.current;
    const answeredAt = answeredAtRef.current;
    const talkSeconds = answered && answeredAt ? Math.max(0, (activeCall.endedAt - answeredAt) / 1000) : 0;
    window.dispatchEvent(
      new CustomEvent("ops:call-outcome", { detail: { phone, answered, talkSeconds } }),
    );
    // Sales brands (not Sanad): a real conversation (answered ≥ 50s) starts the
    // 7-day "don't annoy the customer" cooldown on this number.
    if (CALL_CENTER_BRAND !== "sanad" && answered && talkSeconds >= 50) {
      void fetch("/api/call-center/cooldown", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, brand: CALL_CENTER_BRAND, answered, talkSeconds }),
      }).catch(() => {});
    }
  }, [activeCall?.endedAt, activeCall?.manualLogId, activeCall?.startedAt, activeCall?.lead?.phone, CALL_CENTER_BRAND]);

  const recordSessionDial = () => {
    setCallsMadeToday((current) => current + 1);
  };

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
    return Math.min(100, Math.round((connectedCalls / callsMadeToday) * 100));
  }, [callsMadeToday, connectedCalls]);

  const visibleManualCallLogs = useMemo(() => {
    return manualCallLogs.filter((log) => {
      if (logDirectionFilter === "inbound") return isInboundCallLog(log);
      if (logDirectionFilter === "outbound") return isOutboundCallLog(log);
      return true;
    });
  }, [manualCallLogs, logDirectionFilter]);

  const genericWhatsAppNames = useMemo(
    () => [t.inboundDonorLogTitle, t.inboundCallName, t.manualCallName, t.redialName],
    [t.inboundDonorLogTitle, t.inboundCallName, t.manualCallName, t.redialName],
  );

  const manualWhatsAppDefaultPhone = useMemo(() => {
    const activeDigits = activeCall?.lead.phone?.replace(/\D/g, "") || "";
    if (activeDigits.length >= 10) return activeCall!.lead.phone;

    const dialDigits = manualDialNumber.replace(/\D/g, "");
    if (dialDigits.length >= 10) return manualDialNumber;

    return "";
  }, [activeCall, manualDialNumber]);

  const manualWhatsAppCustomerName = useMemo(
    () => resolveWhatsAppCustomerName(activeCall?.lead.name, genericWhatsAppNames),
    [activeCall?.lead.name, genericWhatsAppNames],
  );

  useEffect(() => {
    if (activeCall) {
      lastActiveCallForWhatsAppRef.current = activeCall;
    }
  }, [activeCall]);

  async function sendWhatsAppOnCallEnd(params: {
    callWasAnswered: boolean;
    customerPhone?: string;
    callId: string;
    leadId?: string;
    agentId?: string;
    agentName?: string;
    customerName?: string;
  }) {
    const {
      callWasAnswered,
      customerPhone,
      callId,
      leadId,
      agentId,
      agentName,
      customerName,
    } = params;

    if (!callWasAnswered) {
      console.warn("[Call Center EGY] Skipping WhatsApp after call: call was not answered", {
        callId,
      });
      return;
    }
    if (!customerPhone || !isValidWhatsAppPhone(customerPhone)) {
      console.warn("[Call Center EGY] Skipping WhatsApp after call: invalid customer phone", {
        callId,
        customerPhone,
      });
      return;
    }
    if (!callId) return;
    if (whatsappSentForCallRef.current[callId]) return;

    whatsappSentForCallRef.current[callId] = true;

    try {
      await sendWhatsAppAfterCall({
        phone: customerPhone,
        callId,
        leadId,
        agentId,
        agentName,
        customerName,
        brand: CALL_CENTER_BRAND,
      });

      console.log("[Call Center EGY] WhatsApp auto-message sent after call:", callId);
    } catch (error) {
      whatsappSentForCallRef.current[callId] = false;
      console.error("[Call Center EGY] Failed to send WhatsApp after call:", error);
    }
  }

  const wasCallAnsweredForWhatsApp = (call: ActiveCall | null) => {
    if (!call) return false;
    if (currentCallConnectedRef.current) return true;
    if (sipPhaseRef.current === "active") return true;

    const endedAt = call.endedAt ?? Date.now();
    const durationSeconds = Math.floor((endedAt - call.startedAt) / 1000);
    return durationSeconds >= MIN_CONNECTED_SECONDS;
  };

  const triggerAutoWhatsAppAfterCall = () => {
    const call = lastActiveCallForWhatsAppRef.current ?? activeCallRef.current;
    if (!call) {
      console.warn("[Call Center EGY] Skipping WhatsApp after call: no active call snapshot");
      return;
    }

    const callWasAnswered = wasCallAnsweredForWhatsApp(call);
    if (callWasAnswered && !currentCallConnectedRef.current) {
      markCurrentCallConnected();
    }

    void sendWhatsAppOnCallEnd({
      callWasAnswered,
      customerPhone: call.lead.phone,
      callId: call.manualLogId || call.lead.id,
      leadId: call.lead.id,
      agentId: agentProfile.username,
      agentName: agentProfile.displayName,
      customerName: resolveWhatsAppCustomerName(call.lead.name, genericWhatsAppNames),
    });
  };

  const triggerAutoWhatsAppRef = useRef(triggerAutoWhatsAppAfterCall);
  triggerAutoWhatsAppRef.current = triggerAutoWhatsAppAfterCall;

  useEffect(() => {
    if (!agentProfile.username || agentProfile.username === "unknown-agent") return;
    const saved = loadSessionCallStats(agentProfile.username);
    setCallsMadeToday(saved.callsMadeToday);
    setConnectedCalls(saved.connectedCalls);
  }, [agentProfile.username]);

  useEffect(() => {
    if (!agentProfile.username || agentProfile.username === "unknown-agent") return;
    saveSessionCallStats(agentProfile.username, { callsMadeToday, connectedCalls });
  }, [agentProfile.username, callsMadeToday, connectedCalls]);

  useEffect(() => {
    if (!agentProfile.username || agentProfile.username === "unknown-agent") return;

    const checkDueCallMeBack = () => {
      if (activeCallMeBackReminder) return;
      const due = getDueCallMeBackReminder(agentProfile.username);
      if (due) setActiveCallMeBackReminder(due);
    };

    checkDueCallMeBack();
    const interval = window.setInterval(checkDueCallMeBack, 15_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") checkDueCallMeBack();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [agentProfile.username, activeCallMeBackReminder]);

  useEffect(() => {
    const handleInboundSipCall = async (event: Event) => {
      const detail = (
        event as CustomEvent<{
          phase: "ringing" | "active" | "ended" | "rejected";
          callerName: string;
          callerExt: string;
        }>
      ).detail;

      if (!detail || !agentProfile.username || agentProfile.username === "unknown-agent") return;

      if (detail.phase === "ringing") {
        if (inboundSessionLogIdRef.current) return;

        const callerExt = detail.callerExt.trim();
        const callerDigits = callerExt.replace(/\D/g, "");
        const phoneNumber = callerDigits || callerExt;
        const startedAt = new Date().toISOString();

        const bootstrapInboundSession = (
          manualLogId: string,
          notes: string | null,
          customerPhone: string,
        ) => {
          inboundSessionLogIdRef.current = manualLogId;
          setActiveCall({
            lead: {
              id: `inbound-${manualLogId}`,
              name: t.inboundDonorLogTitle,
              city: t.leadCity,
              priority: "High",
              phone: customerPhone,
              interest: t.inboundCallName,
              status: "Inbound",
            },
            startedAt: Date.now(),
            source: "inbound",
            manualLogId,
          });
          setAgentStatus("Busy");
          setSipPhase("ringing");
          setCallNotes(notes || "");
        };

        let savedLog: ManualCallLog;
        try {
          savedLog = (await createManualCallLog({
            agent_username: agentProfile.username,
            agent_display_name: agentProfile.displayName,
            agent_extension: agentExtension || null,
            phone_number: phoneNumber,
            routed_number: `${INBOUND_ROUTE_PREFIX}${callerExt}`,
            status: "Dialed",
            notes:
              detail.callerName && detail.callerName !== callerExt
                ? `${t.callerLabel}: ${detail.callerName}`
                : null,
            started_at: startedAt,
          })) as ManualCallLog;
          setDbSaveError(null);
        } catch (error) {
          const message = error instanceof Error ? error.message : t.saveCallFailed;
          setDbSaveError(message);
          console.warn("[Call Center EGY] Unable to save inbound call log.", error);
          bootstrapInboundSession(`pending-inbound-${Date.now()}`, null, phoneNumber);
          return;
        }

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

        bootstrapInboundSession(savedLog.id, savedLog.notes, savedLog.phone_number);
        return;
      }

      if (detail.phase === "active") {
        setSipPhase("active");
        setAgentStatus("Busy");
        markCurrentCallConnected();
        return;
      }

      if (detail.phase === "ended" || detail.phase === "rejected") {
        if (detail.phase === "ended") {
          const endedAt = Date.now();
          setActiveCall((current) => {
            if (!current || current.source !== "inbound") return current;
            const nextCall = { ...current, endedAt };
            activeCallRef.current = nextCall;
            lastActiveCallForWhatsAppRef.current = nextCall;
            const duration = Math.floor((endedAt - current.startedAt) / 1000);
            if (current.manualLogId && duration >= 0) {
              void persistCallDuration(current.manualLogId, duration);
            }
            return nextCall;
          });
          triggerAutoWhatsAppRef.current();
        }
        setSipPhase("idle");
        setAgentStatus("Wrap-up");
        if (detail.phase === "rejected") {
          setActiveCall((current) => {
            if (!current || current.source !== "inbound") return current;
            return { ...current, endedAt: Date.now() };
          });
        }
        inboundSessionLogIdRef.current = null;
      }
    };

    window.addEventListener("ops:sip-inbound-call", handleInboundSipCall);
    return () => window.removeEventListener("ops:sip-inbound-call", handleInboundSipCall);
  }, [
    agentExtension,
    agentProfile.displayName,
    agentProfile.username,
    manualLogDate,
    manualLogSearch,
    t.callerLabel,
    t.inboundDonorLogTitle,
    t.leadCity,
  ]);

  useEffect(() => {
    const nextProfile = resolveCallCenterAgentProfile({
      username: getSessionValue("ops_matrix_username", "m_4058"),
      displayName: getSessionValue("ops_matrix_display_name"),
      suiteCrmUserId: getSessionValue(
        scopedCallCenterStorageKey(CALL_CENTER_BRAND, "ops_matrix_suitecrm_user_id"),
        getSessionValue("ops_matrix_suitecrm_user_id"),
      ),
      extension:
        getSessionValue(scopedCallCenterStorageKey(CALL_CENTER_BRAND, "ops_matrix_cloud_extension")) ||
        getSessionValue(scopedCallCenterStorageKey(CALL_CENTER_BRAND, "ops_matrix_sip_extension")) ||
        getSessionValue("ops_matrix_cloud_extension") ||
        getSessionValue("ops_matrix_sip_extension"),
    });

    setAgentProfile(nextProfile);
    setAgentExtension(nextProfile.extension);

    if (nextProfile.suiteCrmUserId) {
      window.localStorage.setItem(
        scopedCallCenterStorageKey(CALL_CENTER_BRAND, "ops_matrix_suitecrm_user_id"),
        nextProfile.suiteCrmUserId,
      );
      window.localStorage.setItem("ops_matrix_suitecrm_user_id", nextProfile.suiteCrmUserId);
    }
    if (nextProfile.extension) {
      window.localStorage.setItem(
        scopedCallCenterStorageKey(CALL_CENTER_BRAND, "ops_matrix_cloud_extension"),
        nextProfile.extension,
      );
      window.localStorage.setItem(
        scopedCallCenterStorageKey(CALL_CENTER_BRAND, "ops_matrix_sip_extension"),
        nextProfile.extension,
      );
      window.localStorage.setItem(
        scopedCallCenterStorageKey(CALL_CENTER_BRAND, "it_webrtc_inbound_extension"),
        nextProfile.extension,
      );
      window.localStorage.setItem("ops_matrix_cloud_extension", nextProfile.extension);
      window.localStorage.setItem("ops_matrix_sip_extension", nextProfile.extension);
      window.localStorage.setItem("it_webrtc_inbound_extension", nextProfile.extension);
      window.dispatchEvent(
        new CustomEvent("ops:sip-reregister", {
          detail: { extension: nextProfile.extension, brand: CALL_CENTER_BRAND },
        }),
      );
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadManualCallLogs = async () => {
      if (!agentProfile.username || agentProfile.username === "unknown-agent") return;

      const searchDigits = manualLogSearch.replace(/\D/g, "");
      setIsLoadingManualLogs(true);

      try {
        const logs = await fetchManualCallLogs({
          agentUsername: agentProfile.username,
          date: searchDigits ? undefined : manualLogDate,
          search: searchDigits || undefined,
        });

        if (!isMounted) return;
        setManualCallLogs(logs as ManualCallLog[]);
        setDbSaveError(null);
      } catch (error) {
        if (!isMounted) return;
        const message = error instanceof Error ? error.message : t.saveCallFailed;
        setDbSaveError(message);
        console.warn("[Call Center EGY] Unable to load manual call logs.", error);
        setManualCallLogs([]);
      } finally {
        if (isMounted) setIsLoadingManualLogs(false);
      }
    };

    void loadManualCallLogs();
    return () => {
      isMounted = false;
    };
  }, [agentProfile.username, manualLogDate, manualLogSearch]);

  const persistCallDuration = async (manualLogId: string, durationSeconds: number) => {
    if (manualLogId.startsWith("pending-")) return;

    try {
      const data = (await patchManualCallLog(manualLogId, {
        duration_seconds: durationSeconds,
        ended_at: new Date().toISOString(),
      })) as ManualCallLog;

      setManualCallLogs((current) =>
        current.map((log) => (log.id === manualLogId ? data : log)),
      );
    } catch (error) {
      console.warn("[Call Center EGY] Unable to persist call duration.", error);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadTodayRegisteredCalls = async () => {
      if (!agentProfile.username || agentProfile.username === "unknown-agent") return;

      try {
        const count = await countManualCallsForDay(
          agentProfile.username,
          getDateInputValue(),
        );

        if (!isMounted) return;
        setDailyRegisteredCalls(count);
      } catch (error) {
        if (!isMounted) return;
        console.warn("[Call Center EGY] Unable to count today's manual calls.", error);
        setDailyRegisteredCalls(0);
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
        markCurrentCallConnected();
        return;
      }

      if (state === "idle") {
        setActiveCall((current) => {
          if (!current) {
            setAgentStatus("Available");
            return null;
          }

          const endedAt = current.endedAt ?? Date.now();
          const duration = Math.floor((endedAt - current.startedAt) / 1000);
          if (duration >= MIN_CONNECTED_SECONDS) {
            markCurrentCallConnected();
          }
          if (current.manualLogId && duration >= 0) {
            void persistCallDuration(current.manualLogId, duration);
          }

          const nextCall = current.endedAt ? current : { ...current, endedAt };
          activeCallRef.current = nextCall;
          lastActiveCallForWhatsAppRef.current = nextCall;
          return nextCall;
        });
        triggerAutoWhatsAppRef.current();
        setSipPhase("idle");
        setAgentStatus("Wrap-up");
      }
    };

    const handleOutboundState = (event: Event) => {
      const state = (event as CustomEvent<{ state?: string }>).detail?.state;
      if (state === "Calling" || state === "Ringing") setSipPhase("ringing");
      if (state === "Connected") {
        setSipPhase("active");
        markCurrentCallConnected();
      }
      if (state === "Ended") {
        setSipPhase("idle");
        markCurrentCallConnected();
        const current = activeCallRef.current;
        if (current && !current.endedAt) {
          const nextCall = { ...current, endedAt: Date.now() };
          activeCallRef.current = nextCall;
          lastActiveCallForWhatsAppRef.current = nextCall;
          setActiveCall(nextCall);
        }
        triggerAutoWhatsAppRef.current();
      }
      if (state === "Failed") setSipPhase("idle");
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
    dispatchSipCall(routedNumber, t.callTag(cleanedNumber));
    resetCurrentCallConnectionFlag();
    recordSessionDial();
    setActiveCall({
      lead: {
        id: `manual-${manualLogId}`,
        name: options?.redialName ? t.redialName : t.manualCallName,
        city: t.leadCity,
        priority: "Medium",
        phone: cleanedNumber,
        interest: t.leadInterest,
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

    const routedNumber = `${dialPrefix}${cleanedNumber}`;
    const startedAt = new Date().toISOString();

    let savedLog: ManualCallLog;
    try {
      savedLog = (await createManualCallLog({
        agent_username: agentProfile.username,
        agent_display_name: agentProfile.displayName,
        agent_extension: agentExtension || null,
        phone_number: cleanedNumber,
        routed_number: routedNumber,
        status: options?.status || "Dialed",
        notes: options?.redialNote || null,
        started_at: startedAt,
      })) as ManualCallLog;
      setDbSaveError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : t.saveCallFailed;
      setDbSaveError(message);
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
    setSaleAmount("");
    setSaleError("");
  };

  const persistNotes = async () => {
    if (!activeCall?.manualLogId || !canSaveToActiveCall || activeCall.manualLogId.startsWith("pending-")) return;

    const trimmed = callNotes.trim();
    try {
      const data = (await patchManualCallLog(activeCall.manualLogId, {
        notes: trimmed || null,
      })) as ManualCallLog;

      setManualCallLogs((current) =>
        current.map((log) => (log.id === activeCall.manualLogId ? data : log)),
      );
    } catch (error) {
      console.warn("[Call Center EGY] Unable to persist notes.", error);
    }
  };

  // Shared dial path: identical treatment whether the agent typed the number or
  // clicked "call" on a CRM lead (same duplicate check + same startManualCall routing).
  const dialNumber = async (rawPhone: string) => {
    const cleanedNumber = String(rawPhone || "").replace(/\D/g, "");
    if (!cleanedNumber || isSavingManualCall) return;

    // Sales brands (not Sanad): block a re-call within the 7-day cooldown unless a
    // WhatsApp was exchanged. Show the agent WHEN they last spoke + when it clears.
    if (CALL_CENTER_BRAND !== "sanad") {
      try {
        const r = await fetch(
          `/api/call-center/cooldown?phone=${encodeURIComponent(cleanedNumber)}&brand=${CALL_CENTER_BRAND}`,
          { cache: "no-store" },
        );
        const j = await r.json();
        if (j?.ok && j.blocked) {
          setCooldownModal({
            open: true,
            phone: cleanedNumber,
            lastCallAt: j.lastCallAt ?? null,
            allowedAt: j.allowedAt ?? null,
            agentName: j.agentName ?? null,
          });
          return;
        }
      } catch {
        /* if the check fails, never block the agent from dialing */
      }
    }

    setManualDialNumber(rawPhone);
    setIsSavingManualCall(true);

    try {
      const existingLog = await findLatestManualCallByPhone(
        agentProfile.username,
        cleanedNumber,
      );

      if (existingLog) {
        setIsSavingManualCall(false);
        setDuplicateManualCall({
          phoneNumber: cleanedNumber,
          lastCall: existingLog as ManualCallLog,
        });
        return;
      }
    } catch (duplicateCheckError) {
      setIsSavingManualCall(false);
      console.warn("[Call Center EGY] Unable to check duplicate manual call.", duplicateCheckError);
      return;
    }

    await startManualCall(cleanedNumber);
    setIsSavingManualCall(false);
  };

  const handleManualDial = () => dialNumber(manualDialNumber);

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
      redialNote: t.redialDuplicate(
        lastDate,
        lastCall.disposition || lastCall.status,
      ),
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

    if (isInboundCallLog(log)) {
      const callerExt = getInboundCallerExt(log);
      if (isEgyptianMobileNumber(log.phone_number)) {
        await startManualCall(log.phone_number.replace(/\D/g, ""), {
          status: "Redial",
          allowDialOnSaveError: true,
          existingLogId: log.id,
          redialNote: t.redialFromHistory(lastDate),
        });
      } else {
        window.dispatchEvent(
          new CustomEvent("ops:sip-outbound-call", {
            detail: {
              ext: callerExt.replace(/[^\d*#]/g, ""),
              name: log.notes || callerExt,
            },
          }),
        );
      }
      setIsSavingManualCall(false);
      setRedialingLogId(null);
      return;
    }

    await startManualCall(log.phone_number, {
      status: "Redial",
      allowDialOnSaveError: true,
      existingLogId: log.id,
      redialNote: t.redialFromHistory(lastDate),
    });

    setIsSavingManualCall(false);
    setRedialingLogId(null);
  };

  const recordSale = async () => {
    if (!activeCall || !canSaveToActiveCall || isRecordingSale) return;
    const amount = Number(String(saleAmount).replace(/[^\d.]/g, ""));
    if (!amount || amount <= 0) {
      setSaleError(t.saleInvalidAmount);
      return;
    }

    setIsRecordingSale(true);
    setSaleError("");
    try {
      const response = await fetch("/api/crm/opportunities/from-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          currency: product.currencyCode,
          customerName: activeCall.lead.name || "",
          phone: activeCall.lead.phone || "",
          agentUsername: agentProfile.username,
          notes: callNotes.trim() || null,
          productId: saleProduct || null,
          productName: saleProduct ? findProduct(saleProduct)?.ar ?? null : null,
        }),
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || t.saleFailed);
      }
      // Mark the call as a successful outcome and close the wrap-up.
      setSaleAmount("");
      setSaleProduct("");
      await saveDisposition("Interested");
    } catch (error) {
      const message = error instanceof Error ? error.message : t.saleFailed;
      setSaleError(message);
    } finally {
      setIsRecordingSale(false);
    }
  };

  const saveDisposition = async (disposition: string) => {
    if (!activeCall || !canSaveToActiveCall) return;

    setIsSavingDisposition(disposition);
    try {
      if (
        (activeCall.source === "manual" || activeCall.source === "inbound") &&
        activeCall.manualLogId &&
        !activeCall.manualLogId.startsWith("pending-")
      ) {
        const endedAt = activeCall.endedAt
          ? new Date(activeCall.endedAt).toISOString()
          : new Date().toISOString();
        const duration = Math.floor(
          ((activeCall.endedAt ?? Date.now()) - activeCall.startedAt) / 1000,
        );
        const data = (await patchManualCallLog(activeCall.manualLogId, {
          status: "Completed",
          disposition,
          notes: callNotes.trim() || null,
          duration_seconds: duration,
          ended_at: endedAt,
        })) as ManualCallLog;

        setManualCallLogs((current) =>
          current.map((log) => (log.id === activeCall.manualLogId ? (data as ManualCallLog) : log)),
        );
        if (successfulDispositions.has(disposition)) {
          markCurrentCallConnected();
        }
        if (
          disposition === CALL_BACK_LATER_DISPOSITION &&
          activeCall.lead.phone &&
          agentProfile.username
        ) {
          const reminder = createCallMeBackReminder({
            phoneNumber: activeCall.lead.phone,
            manualLogId: activeCall.manualLogId ?? null,
            agentUsername: agentProfile.username,
            notes: callNotes.trim() || null,
          });
          upsertCallMeBackReminder(agentProfile.username, reminder);
        }
        setActiveCall(null);
        setAgentStatus("Available");
        setSipPhase("idle");
        setWrapUpSecondsLeft(0);
        setCallNotes("");
        return;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : t.saveDispositionFailed;
      setDbSaveError(message);
      console.warn("[Call Center EGY] save disposition failed", error);
    } finally {
      setIsSavingDisposition(null);
    }
  };

  const handleCancelCallMeBack = () => {
    if (!activeCallMeBackReminder || !agentProfile.username) return;
    removeCallMeBackReminder(agentProfile.username, activeCallMeBackReminder.id);
    setActiveCallMeBackReminder(null);
  };

  const handleSnoozeCallMeBack = () => {
    if (!activeCallMeBackReminder || !agentProfile.username) return;

    const nextMinutes = activeCallMeBackReminder.snoozeMinutes * 2;
    const updated: CallMeBackReminder = {
      ...activeCallMeBackReminder,
      snoozeMinutes: nextMinutes,
      remindAt: Date.now() + nextMinutes * 60_000,
    };
    updateCallMeBackReminder(agentProfile.username, updated);
    setActiveCallMeBackReminder(null);
  };

  const handleCallMeBackNow = async () => {
    if (!activeCallMeBackReminder || !agentProfile.username || isCallMeBackDialing) return;
    if (activeCall && !activeCall.endedAt) return;

    const { phoneNumber, manualLogId, id } = activeCallMeBackReminder;
    setIsCallMeBackDialing(true);
    removeCallMeBackReminder(agentProfile.username, id);
    setActiveCallMeBackReminder(null);

    setActiveCall(null);
    setWrapUpSecondsLeft(0);
    setIsSavingManualCall(true);

    await startManualCall(phoneNumber, {
      status: "Redial",
      allowDialOnSaveError: true,
      existingLogId: manualLogId ?? undefined,
      redialNote: t.callMeBackRedialNote,
    });

    setIsSavingManualCall(false);
    setIsCallMeBackDialing(false);
  };

  const statusTone =
    agentStatus === "Available"
      ? "border-[var(--b-200)] bg-[var(--b-50)] text-[var(--b-800)]"
      : agentStatus === "Busy"
        ? "border-rose-200 bg-rose-50 text-rose-800"
        : "border-amber-200 bg-amber-50 text-amber-800";

  const statusLabel =
    agentStatus === "Available" ? t.available : agentStatus === "Busy" ? t.busy : t.wrapUp;

  const metrics = [
    {
      label: t.callsToday,
      hint: t.callsTodayHint,
      value: callsMadeToday,
      icon: PhoneCall,
      accent: "from-[var(--b-500)] to-[var(--c-500)]",
      glow: "shadow-[color:var(--b-200)]/60",
    },
    {
      label: t.registeredToday,
      hint: t.registeredTodayHint,
      value: dailyRegisteredCalls,
      icon: CalendarDays,
      accent: "from-sky-500 to-indigo-500",
      glow: "shadow-sky-200/60",
    },
    {
      label: t.connectRatio,
      hint: callsMadeToday
        ? isAr
          ? `${connectedCalls} من ${callsMadeToday} مكالمة تم الرد عليها في هذه الجلسة`
          : `${connectedCalls} of ${callsMadeToday} session dials were answered`
        : t.connectRatioHint,
      value: `${connectedRatio}%`,
      icon: Signal,
      accent: "from-orange-400 to-rose-400",
      glow: "shadow-orange-200/60",
    },
  ];

  const logDayLabel = new Date(`${manualLogDate}T00:00:00`).toLocaleDateString(locale, {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const isWhatsAppLogView = logDirectionFilter === "whatsapp";
  const isLeadsView = logDirectionFilter === "leads";

  const whatsAppHistoryLabels = useMemo(
    () => ({
      noConversations: t.whatsAppNoConversations,
      noMessages: t.whatsAppNoMessages,
      loadFailed: t.whatsAppLoadFailed,
      inbound: t.whatsAppInbound,
      outbound: t.whatsAppOutbound,
      messagesCount: t.whatsAppMessagesCount,
      lastActivity: t.whatsAppLastActivity,
      openConversation: t.whatsAppConversationTitle,
      conversationTitle: t.whatsAppConversationTitle,
      whatsAppId: t.whatsAppIdLabel,
      close: t.whatsAppClose,
      replyPlaceholder: t.whatsAppReplyPlaceholder,
      replyLabel: t.whatsAppReplyLabel,
      sendReply: t.whatsAppSendReply,
      sending: t.whatsAppSending,
      replyFailed: t.whatsAppReplyFailed,
      attachFile: t.whatsAppAttachFile,
      removeAttachment: t.whatsAppRemoveAttachment,
      mediaUnsupported: t.whatsAppMediaUnsupported,
      mediaTooLarge: t.whatsAppMediaTooLarge,
    }),
    [t],
  );

  return (
    <div data-brand={theme} className="relative box-border w-full max-w-full space-y-3 overflow-x-hidden pb-20 text-slate-800 sm:space-y-5 xl:space-y-6 xl:pb-6" dir={isAr ? "rtl" : "ltr"}>
      <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <motion.div
          className="absolute -left-20 top-10 h-72 w-72 rounded-full bg-gradient-to-br from-[var(--b-300)]/40 to-[var(--c-200)]/20 blur-3xl"
          animate={{ y: [0, -28, 0], rotateZ: [0, 8, 0] }}
          transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="absolute right-0 top-32 h-80 w-80 rounded-full bg-gradient-to-br from-orange-300/35 to-rose-200/20 blur-3xl"
          animate={{ y: [0, 24, 0], rotateZ: [0, -10, 0] }}
          transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }}
        />
        <motion.div
          className="absolute bottom-0 left-1/3 h-64 w-64 rounded-full bg-gradient-to-br from-sky-300/30 to-indigo-200/20 blur-3xl"
          animate={{ scale: [1, 1.08, 1], opacity: [0.5, 0.8, 0.5] }}
          transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>

      <AgentViewSwitcher current="calls" callsPath={callsPath} />

      {cooldownModal.open && (() => {
        const last = cooldownModal.lastCallAt ? new Date(cooldownModal.lastCallAt) : null;
        const allowed = cooldownModal.allowedAt ? new Date(cooldownModal.allowedAt) : null;
        const daysLeft = allowed ? Math.max(1, Math.ceil((allowed.getTime() - Date.now()) / 86_400_000)) : null;
        const lastStr = last
          ? last.toLocaleString(locale, { weekday: "long", day: "2-digit", month: "long", hour: "2-digit", minute: "2-digit" })
          : "";
        const allowedStr = allowed
          ? allowed.toLocaleDateString(locale, { weekday: "long", day: "2-digit", month: "long" })
          : "";
        return (
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
            dir={isAr ? "rtl" : "ltr"}
            onClick={() => setCooldownModal((s) => ({ ...s, open: false }))}
          >
            <div
              className="w-full max-w-md rounded-3xl border border-amber-200 bg-white p-6 text-center shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-3xl">
                ⏳
              </div>
              <h3 className="text-lg font-black text-slate-900">
                {isAr ? "الرقم في فترة راحة" : "Number in cooldown"}
              </h3>
              <p className="mt-1 font-mono text-sm font-bold text-slate-500" dir="ltr">
                {cooldownModal.phone}
              </p>
              <p className="mt-4 text-sm leading-7 text-slate-700">
                {isAr ? (
                  <>
                    تم الاتصال بهذا الرقم يوم <b>{lastStr}</b>
                    {cooldownModal.agentName ? <> (بواسطة {cooldownModal.agentName})</> : null}.
                    <br />
                    لتجنّب إزعاج العميل، تقدر تكلّمه تاني بعد <b>{daysLeft} يوم</b> (يوم <b>{allowedStr}</b>).
                    <br />
                    محتاج تكلّمه دلوقتي؟ ابعتله رسالة واتساب الأول 👍
                  </>
                ) : (
                  <>
                    This number was last called on <b>{lastStr}</b>
                    {cooldownModal.agentName ? <> (by {cooldownModal.agentName})</> : null}.
                    <br />
                    To avoid disturbing the customer, you can call again in <b>{daysLeft} day(s)</b> (on <b>{allowedStr}</b>).
                    <br />
                    Need to reach them now? Send a WhatsApp message first 👍
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setCooldownModal((s) => ({ ...s, open: false }))}
                className="mt-5 w-full rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-black text-white transition hover:bg-slate-800"
              >
                {isAr ? "تمام" : "OK"}
              </button>
            </div>
          </div>
        );
      })()}

      {dbSaveError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold leading-6 text-rose-900 shadow-sm">
          {dbSaveError}
        </div>
      )}

      {duplicateManualCall && (
        <div className="fixed inset-0 z-[2147483000] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-md">
          <motion.div
            initial={{ opacity: 0, scale: 0.92, rotateX: 8 }}
            animate={{ opacity: 1, scale: 1, rotateX: 0 }}
            className="w-full max-w-lg rounded-[2rem] border border-orange-200 bg-white/95 p-6 shadow-[0_30px_80px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-orange-200 bg-orange-50 text-orange-600">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-orange-600">{t.duplicateTitle}</p>
                  <h2 className="mt-1 text-xl font-black text-slate-900">{t.duplicateHeading}</h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateManualCall(null)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                aria-label={t.closeLabel}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-sm leading-7 text-slate-600">
                {t.duplicateNumber}{" "}
                <span className="font-mono font-black text-slate-900" dir="ltr">
                  {duplicateManualCall.phoneNumber}
                </span>{" "}
                {t.duplicateBody}
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <p className="text-xs text-slate-500">{t.lastCallDate}</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {new Date(duplicateManualCall.lastCall.started_at).toLocaleString(locale, {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                  <p className="text-xs text-slate-500">{t.lastResult}</p>
                  <p className="mt-1 text-sm font-bold text-slate-900">
                    {formatDispositionLabel(
                      duplicateManualCall.lastCall.disposition || duplicateManualCall.lastCall.status,
                      isAr,
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void handleRedialDuplicate()}
                disabled={isSavingManualCall}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[var(--b-600)] to-[var(--c-600)] px-4 py-3 text-sm font-black text-white shadow-lg shadow-[color:var(--b-200)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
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
                className="inline-flex items-center justify-center rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
              >
                {t.closeViewHistory}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {activeCallMeBackReminder && (
        <div className="fixed inset-0 z-[2147483100] flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-6 backdrop-blur-md sm:pt-8">
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-full max-w-lg rounded-[2rem] border border-sky-200 bg-white/95 p-6 shadow-[0_30px_80px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-sky-200 bg-sky-50 text-sky-600">
                <BellRing className="h-6 w-6" />
              </div>
              <div>
                <p className="text-xs font-semibold text-sky-600">{t.callMeBackTitle}</p>
                <h2 className="mt-1 text-xl font-black text-slate-900">{t.callMeBackHeading}</h2>
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-sm leading-7 text-slate-600">{t.callMeBackBody}</p>
              <p className="mt-3 font-mono text-2xl font-black text-[var(--b-700)]" dir="ltr">
                {activeCallMeBackReminder.phoneNumber}
              </p>
              {activeCallMeBackReminder.notes && (
                <p className="mt-3 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                  {activeCallMeBackReminder.notes}
                </p>
              )}
            </div>

            <div className="mt-5 grid gap-3">
              <button
                type="button"
                onClick={() => void handleCallMeBackNow()}
                disabled={isCallMeBackDialing || isLiveCallBlocking}
                className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[var(--b-600)] to-[var(--c-600)] px-4 py-3 text-sm font-black text-white shadow-lg shadow-[color:var(--b-200)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isCallMeBackDialing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneCall className="h-4 w-4" />
                )}
                {t.callMeBackCallNow}
              </button>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleSnoozeCallMeBack}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800 transition hover:bg-amber-100"
                >
                  <Clock3 className="h-4 w-4" />
                  {t.callMeBackSnooze(activeCallMeBackReminder.snoozeMinutes * 2)}
                </button>
                <button
                  type="button"
                  onClick={handleCancelCallMeBack}
                  className="inline-flex items-center justify-center rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  {t.callMeBackCancel}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      <motion.section
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative hidden max-w-full overflow-hidden rounded-[1.25rem] border border-white/70 bg-white/75 p-4 shadow-[0_24px_60px_rgba(14,116,144,0.12)] backdrop-blur-xl sm:block sm:rounded-[2rem] sm:p-6"
      >
        <div className="relative flex flex-col gap-4 sm:gap-6 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex items-start gap-3 sm:gap-4">
            <motion.div
              className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[var(--b-100)] bg-white shadow-md shadow-[color:var(--b-100)]/80 sm:h-14 sm:w-14 sm:rounded-2xl"
              whileHover={{ rotateY: 12, scale: 1.03 }}
              transition={{ type: "spring", stiffness: 180, damping: 16 }}
            >
              <Image src={product.logo} alt={product.logoAlt} fill className="object-cover" priority />
            </motion.div>
            <div className="min-w-0">
              <p className="mb-1.5 inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--b-100)] bg-[var(--b-50)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--b-700)] sm:mb-2 sm:gap-2 sm:px-3 sm:py-1 sm:text-xs">
                <Heart className="h-3 w-3 fill-[var(--b-500)] text-[var(--b-500)] sm:h-3.5 sm:w-3.5" />
                <span className="truncate">{product.orgBadge[language]}</span>
              </p>
              <h1 className="text-xl font-black tracking-tight text-slate-900 sm:text-4xl">
                {product.pageTitle[language]}
              </h1>
              <p className="mt-2 hidden max-w-2xl text-sm leading-7 text-slate-600 sm:mt-3 sm:block">
                {product.subtitle[language]}
              </p>
            </div>
          </div>

          <div className={`w-full rounded-2xl border p-3 shadow-sm sm:max-w-xs sm:p-4 ${statusTone}`}>
            <p className="text-xs font-semibold opacity-80">{t.agentStatus}</p>
            <select
              value={agentStatus}
              onChange={(event) => setAgentStatus(event.target.value as AgentStatus)}
              className="mobile-input mobile-touch mt-2 w-full rounded-xl border border-white/60 bg-white/80 px-3 py-2 font-bold text-slate-800 outline-none"
            >
              <option value="Available">{t.available}</option>
              <option value="Busy">{t.busy}</option>
              <option value="Wrap-up">{t.wrapUp}</option>
            </select>
            <p className="mt-1 text-[11px] opacity-70">{statusLabel}</p>
          </div>
        </div>
      </motion.section>

      <section className="hidden max-w-full grid-cols-3 gap-3 sm:grid md:gap-4">
        {metrics.map((metric, index) => {
          const Icon = metric.icon;
          return (
            <motion.div
              key={metric.label}
              initial={{ opacity: 0, y: 20, rotateX: 10 }}
              animate={{ opacity: 1, y: 0, rotateX: 0 }}
              transition={{ delay: index * 0.08, duration: 0.45 }}
              className={`max-w-full rounded-[1.15rem] border border-white/80 bg-white/85 p-3 shadow-lg sm:rounded-[1.35rem] sm:p-4 ${metric.glow} backdrop-blur-xl`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-bold leading-4 text-slate-800 sm:text-xs">{metric.label}</span>
                <div className={`rounded-lg bg-gradient-to-br ${metric.accent} p-1.5 text-white shadow-sm sm:rounded-xl sm:p-2`}>
                  <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                </div>
              </div>
              <p className="mt-1.5 text-2xl font-black tracking-tight text-slate-900 sm:mt-2.5 sm:text-3xl">{metric.value}</p>
              <p className="mt-1 hidden text-[11px] leading-5 text-slate-500 sm:mt-1.5 sm:block">{metric.hint}</p>
              <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-[var(--b-100)] bg-[var(--b-50)] px-2 py-0.5 text-[10px] font-semibold text-[var(--b-700)] sm:mt-3 sm:gap-2 sm:px-3 sm:py-1 sm:text-[11px]">
                <CircleDot className="h-2.5 w-2.5 fill-[var(--b-500)] sm:h-3 sm:w-3" />
                {t.live}
              </span>
            </motion.div>
          );
        })}
      </section>

      <section className="grid w-full max-w-full grid-cols-1 gap-3 overflow-x-hidden sm:gap-4 xl:grid-cols-[1fr_380px] xl:gap-5">
        <motion.aside
          initial={{ opacity: 0, x: isAr ? -20 : 20 }}
          animate={{ opacity: 1, x: 0 }}
          className="order-1 max-w-full overflow-hidden rounded-xl border border-white/80 bg-white/88 p-3 shadow-[0_24px_60px_rgba(249,115,22,0.1)] backdrop-blur-xl sm:rounded-[1.75rem] sm:p-4 xl:order-none xl:col-start-2 xl:row-start-1 xl:p-5"
        >
          <div className={`mb-3 rounded-xl border p-2.5 sm:hidden ${statusTone}`}>
            <p className="text-[10px] font-semibold opacity-80">{t.agentStatus}</p>
            <select
              value={agentStatus}
              onChange={(event) => setAgentStatus(event.target.value as AgentStatus)}
              className="mobile-input mobile-touch mt-1 w-full rounded-lg border border-white/60 bg-white/80 px-2 py-1.5 text-sm font-bold text-slate-800 outline-none"
            >
              <option value="Available">{t.available}</option>
              <option value="Busy">{t.busy}</option>
              <option value="Wrap-up">{t.wrapUp}</option>
            </select>
          </div>

          <div className="mb-3 flex items-center justify-between gap-2 sm:mb-4">
            <div>
              <p className="text-xs font-semibold text-orange-600">{t.callControl}</p>
              <h2 className="mt-1 text-lg font-black text-slate-900 sm:text-xl">{t.agentPanel}</h2>
            </div>
            <div className="rounded-xl bg-gradient-to-br from-orange-400 to-rose-400 p-2 text-white shadow-md sm:p-2.5">
              <Headphones className="h-4 w-4 sm:h-5 sm:w-5" />
            </div>
          </div>

          <label className="mb-3 block rounded-xl border border-[var(--b-100)] bg-[var(--b-50)]/60 p-3 sm:mb-4 sm:rounded-2xl sm:p-4">
            <span className="text-xs font-semibold text-[var(--b-800)]">{t.directDial}</span>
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
                placeholder={t.phonePlaceholder}
                inputMode="tel"
                disabled={isLiveCallBlocking}
                className="mobile-input mobile-touch min-w-0 flex-1 rounded-xl border border-[var(--b-200)] bg-white px-3 py-2.5 font-mono text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-[var(--b-400)] disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => void handleManualDial()}
                disabled={
                  !manualDialNumber.replace(/\D/g, "") || isSavingManualCall || isLiveCallBlocking
                }
                className="mobile-touch inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[var(--b-600)] to-[var(--c-600)] px-4 text-sm font-black text-white shadow-md transition active:scale-[0.98] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isSavingManualCall ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PhoneCall className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">{isSavingManualCall ? t.saving : t.dial}</span>
              </button>
            </div>
          </label>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:rounded-2xl sm:p-4">
            <p className="text-xs text-slate-500">{t.currentCall}</p>
            <h3 className="mt-2 text-base font-black text-slate-900 sm:text-lg">
              {activeCall ? activeCall.lead.name : t.noActiveCall}
            </h3>
            {activeCall?.source === "inbound" && (
              <p className="mt-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-bold leading-6 text-violet-900">
                {t.inboundMotivation}
              </p>
            )}
            {activeCall?.lead.phone && activeCall.source !== "inbound" && (
              <p className="mt-1 font-mono text-sm text-[var(--b-700)]" dir="ltr">
                {activeCall.lead.phone}
              </p>
            )}

            {sipPhase === "ringing" && (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800">
                {t.calling}
              </p>
            )}
            {sipPhase === "active" && (
              <p className="mt-3 rounded-xl border border-[var(--b-200)] bg-[var(--b-50)] px-3 py-2 text-xs font-bold text-[var(--b-800)]">
                {t.connected}
              </p>
            )}
            {activeCall?.endedAt && wrapUpSecondsLeft > 0 && (
              <p className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-800">
                {t.wrapUpRemaining(wrapUpSecondsLeft)}
              </p>
            )}

            <div className="mt-4 flex items-center justify-between rounded-xl border border-[var(--b-100)] bg-white px-4 py-3 shadow-inner">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
                <Clock3 className="h-4 w-4 text-[var(--b-600)]" />
                {t.duration}
              </span>
              <span className="font-mono text-xl font-black text-slate-900 sm:text-2xl" dir="ltr">
                {formatDuration(elapsedSeconds)}
              </span>
            </div>

            {canHangUp && (
              <button
                type="button"
                onClick={handleHangupCall}
                className="mobile-touch mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-sm font-black text-rose-700 transition active:scale-[0.98] hover:bg-rose-100"
              >
                <PhoneOff className="h-4 w-4" />
                {t.hangUp}
              </button>
            )}
          </div>

          <label className="mt-4 block">
            <span className="mb-2 inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
              <MessageSquareText className="h-4 w-4 text-sky-600" />
              {t.callNotes}
            </span>
            <textarea
              value={callNotes}
              onChange={(event) => setCallNotes(event.target.value)}
              onBlur={() => void persistNotes()}
              disabled={!canSaveToActiveCall}
              placeholder={t.notesPlaceholder}
              className="mobile-input min-h-20 w-full resize-none rounded-xl border border-slate-200 bg-white p-3 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[var(--b-400)] disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-28 sm:p-4"
            />
          </label>

          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
            <span className="mb-2 inline-flex items-center gap-2 text-sm font-bold text-emerald-800">
              <BadgeDollarSign className="h-4 w-4" />
              {t.recordSaleTitle}
            </span>
            {CALL_CENTER_BRAND !== "sanad" && (
              <select
                value={saleProduct}
                onChange={(event) => {
                  const id = event.target.value;
                  setSaleProduct(id);
                  const p = findProduct(id);
                  if (p) setSaleAmount(String(p.price));
                  if (saleError) setSaleError("");
                }}
                disabled={!canSaveToActiveCall || isRecordingSale}
                className="mb-2 w-full rounded-xl border border-emerald-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-emerald-400 disabled:opacity-45"
              >
                <option value="">{language === "ar" ? "اختر المنتج المُباع" : "Select the product sold"}</option>
                {PRODUCT_CATALOG.map((p) => (
                  <option key={p.id} value={p.id}>{language === "ar" ? p.ar : p.en}</option>
                ))}
              </select>
            )}
            <div className="flex items-stretch gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  inputMode="decimal"
                  value={saleAmount}
                  onChange={(event) => {
                    setSaleAmount(event.target.value);
                    if (saleError) setSaleError("");
                  }}
                  disabled={!canSaveToActiveCall || isRecordingSale}
                  placeholder={t.saleAmountPlaceholder}
                  className="mobile-input w-full rounded-xl border border-emerald-200 bg-white py-3 pe-14 ps-3 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-400 disabled:cursor-not-allowed disabled:opacity-45"
                />
                <span className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs font-black text-emerald-700">
                  {product.currencySymbol[language]}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void recordSale()}
                disabled={!canSaveToActiveCall || isRecordingSale}
                className="mobile-touch inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-600 px-4 py-3 text-sm font-black text-white transition active:scale-[0.98] hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isRecordingSale ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {t.recordingSale}
                  </>
                ) : (
                  t.recordSaleButton
                )}
              </button>
            </div>
            {saleError && (
              <p className="mt-2 text-xs font-semibold text-rose-600">{saleError}</p>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {dispositions.map((disposition) => (
              <button
                key={disposition.key}
                type="button"
                onClick={() => void saveDisposition(disposition.key)}
                disabled={!canSaveToActiveCall || Boolean(isSavingDisposition)}
                className="mobile-touch rounded-xl border border-slate-200 bg-white px-2 py-3.5 text-xs font-bold leading-5 text-slate-700 transition active:scale-[0.98] hover:border-[var(--b-300)] hover:bg-[var(--b-50)] hover:text-[var(--b-800)] disabled:cursor-not-allowed disabled:opacity-45 sm:px-3"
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
            className="mobile-touch mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3.5 text-sm font-bold text-orange-800 transition active:scale-[0.98] hover:bg-orange-100"
          >
            <TimerReset className="h-4 w-4" />
            {t.endReset}
          </button>
        </motion.aside>

        <motion.div
          initial={{ opacity: 0, x: isAr ? 20 : -20 }}
          animate={{ opacity: 1, x: 0 }}
          className="order-2 max-w-full overflow-hidden rounded-xl border border-white/80 bg-white/82 p-3 shadow-[0_20px_50px_rgba(15,23,42,0.08)] backdrop-blur-xl sm:rounded-[1.75rem] sm:p-4 xl:order-none xl:col-start-1 xl:row-start-1 xl:p-5"
        >
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 sm:rounded-[1.35rem] sm:p-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--b-700)]">
                  {isLeadsView ? t.filterLeads : isWhatsAppLogView ? t.whatsAppHistoryTitle : t.callLog}
                </p>
                <h3 className="mt-1 text-lg font-black text-slate-900 sm:text-xl">
                  {isLeadsView ? t.filterLeads : isWhatsAppLogView ? t.filterWhatsApp : t.savedCalls}
                </h3>
                {!isLeadsView && (
                  <p className="mt-1 text-xs text-slate-500">
                    {isWhatsAppLogView
                      ? manualLogSearch.replace(/\D/g, "")
                        ? t.whatsAppSearchHistory
                        : t.whatsAppLogForDay(logDayLabel)
                      : manualLogSearch.replace(/\D/g, "")
                        ? t.searchAllHistory
                        : t.logForDay(logDayLabel)}
                  </p>
                )}
                {isWhatsAppLogView && (
                  <p className="mt-1 text-xs font-medium text-emerald-700">
                    {t.whatsAppHistorySubtitle}
                  </p>
                )}
              </div>
              {isLeadsView ? null : !isWhatsAppLogView && isLoadingManualLogs ? (
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[var(--b-600)]" />
              ) : (
                <span
                  className={`shrink-0 rounded-full border px-3 py-1 text-xs font-bold ${
                    isWhatsAppLogView
                      ? "border-emerald-100 bg-emerald-50 text-emerald-700"
                      : "border-[var(--b-100)] bg-[var(--b-50)] text-[var(--b-700)]"
                  }`}
                >
                  {isWhatsAppLogView ? whatsAppConversationCount : visibleManualCallLogs.length}
                </span>
              )}
            </div>

            <div className="scrollbar-thin-x mb-3 flex gap-2 overflow-x-auto pb-1 sm:mb-4">
              {(
                [
                  ["all", t.filterAllCalls],
                  ["inbound", t.filterInboundCalls],
                  ["outbound", t.filterOutboundCalls],
                  ["whatsapp", t.filterWhatsApp],
                  ["leads", t.filterLeads],
                ] as const
              )
                // Sanad agents don't work WhatsApp from here — hide that filter for
                // every Sanad agent (current and future), since they all share this
                // brand.
                .filter(([value]) => !(value === "whatsapp" && CALL_CENTER_BRAND === "sanad"))
                .map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setLogDirectionFilter(value)}
                  className={`mobile-touch shrink-0 snap-start rounded-xl border px-3 text-xs font-bold transition active:scale-[0.98] sm:px-4 sm:text-sm ${
                    logDirectionFilter === value
                      ? value === "inbound"
                        ? "border-violet-300 bg-violet-100 text-violet-900"
                        : value === "outbound"
                          ? "border-[var(--b-300)] bg-[var(--b-100)] text-[var(--b-900)]"
                          : value === "whatsapp"
                            ? "border-emerald-300 bg-emerald-100 text-emerald-900"
                            : value === "leads"
                              ? "border-amber-300 bg-amber-100 text-amber-900"
                              : "border-slate-300 bg-slate-100 text-slate-900"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {!isLeadsView && (
            <div className="mb-4 grid gap-3 xl:grid-cols-[1fr_1.2fr]">
              <label className="block">
                <span className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-600">
                  <CalendarDays className="h-3.5 w-3.5 text-[var(--b-600)]" />
                  {t.historyDate}
                </span>
                <input
                  type="date"
                  value={manualLogDate}
                  onChange={(event) => setManualLogDate(event.target.value || getDateInputValue())}
                  className="mobile-input mobile-touch h-11 w-full rounded-xl border border-slate-200 bg-white px-3 font-bold text-slate-800 outline-none transition focus:border-[var(--b-400)]"
                />
              </label>
              <label className="block">
                <span className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-600">
                  <Search className="h-3.5 w-3.5 text-sky-600" />
                  {t.searchNumber}
                </span>
                <div className="flex gap-2">
                  <input
                    value={manualLogSearch}
                    onChange={(event) => setManualLogSearch(event.target.value)}
                    placeholder={t.searchPlaceholder}
                    inputMode="tel"
                    className="mobile-input mobile-touch h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 font-mono text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-sky-400"
                  />
                  {manualLogSearch && (
                    <button
                      type="button"
                      onClick={() => setManualLogSearch("")}
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-sky-200 hover:text-sky-700"
                      aria-label={t.clearSearch}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </label>
            </div>
            )}

            <div className="max-h-[28vh] space-y-2 overflow-y-auto sm:max-h-[360px] sm:space-y-3 xl:max-h-[520px]">
              {isLeadsView ? (
                <AgentLeadsPanel
                  agentUsername={agentProfile.username}
                  onCall={(phone) => void dialNumber(phone)}
                  isCallDisabled={isSavingManualCall || isLiveCallBlocking}
                  language={language}
                />
              ) : isWhatsAppLogView ? (
                <WhatsAppHistoryPanel
                  date={manualLogDate}
                  search={manualLogSearch}
                  locale={locale}
                  labels={whatsAppHistoryLabels}
                  onCountChange={setWhatsAppConversationCount}
                  brand={CALL_CENTER_BRAND}
                />
              ) : (
                <>
                  {!isLoadingManualLogs && visibleManualCallLogs.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-7 text-center text-sm text-slate-500">
                      {manualLogSearch.replace(/\D/g, "") ? t.noMatch : t.noCallsToday}
                    </div>
                  )}

                  {visibleManualCallLogs.map((log) => {
                const logDuration = getLogDurationSeconds(log);
                const isRedialingThis = redialingLogId === log.id;
                const inboundLog = isInboundCallLog(log);

                return (
                  <motion.div
                    key={log.id}
                    className={`max-w-full rounded-xl border p-3 shadow-sm sm:rounded-2xl sm:p-4 ${
                      inboundLog
                        ? "border-violet-200 bg-violet-50/70 hover:border-violet-300 hover:shadow-md"
                        : "border-slate-200 bg-white hover:border-[var(--b-200)] hover:shadow-md"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-wide ${
                              inboundLog
                                ? "border-violet-200 bg-violet-100 text-violet-800"
                                : "border-[var(--b-200)] bg-[var(--b-50)] text-[var(--b-800)]"
                            }`}
                          >
                            {inboundLog ? t.inboundBadge : t.outboundBadge}
                          </span>
                        </div>
                        <p
                          className={`truncate text-lg font-black text-slate-900 ${inboundLog ? "" : "font-mono"}`}
                          dir={inboundLog ? "rtl" : "ltr"}
                        >
                          {inboundLog ? t.inboundDonorLogTitle : log.phone_number}
                        </p>
                        {!inboundLog && (
                          <p className="mt-1 text-xs text-slate-500" dir="ltr">
                            {t.viaExt(log.routed_number, log.agent_extension || "-")}
                          </p>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                          inboundLog
                            ? "border-violet-200 bg-violet-100 text-violet-800"
                            : "border-sky-100 bg-sky-50 text-sky-700"
                        }`}
                      >
                        {formatDispositionLabel(log.disposition || log.status, isAr)}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-[1fr_auto] gap-2 text-xs text-slate-600">
                      <span
                        className={`rounded-xl border px-3 py-2 ${
                          inboundLog
                            ? "border-violet-100 bg-white/80"
                            : "border-slate-100 bg-slate-50"
                        }`}
                      >
                        {new Date(log.started_at).toLocaleString(locale, {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <span
                        className={`inline-flex min-w-[5.5rem] items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-mono text-sm font-bold ${
                          inboundLog
                            ? "border-violet-200 bg-violet-100 text-violet-800"
                            : "border-[var(--b-100)] bg-[var(--b-50)] text-[var(--b-800)]"
                        }`}
                        dir="ltr"
                        title={t.duration}
                      >
                        <Clock3 className="h-3.5 w-3.5 shrink-0" />
                        {logDuration === null ? "--:--" : formatDuration(logDuration)}
                      </span>
                    </div>

                    {!inboundLog && (
                      <button
                        type="button"
                        onClick={() => void handleRedialFromLog(log)}
                        disabled={isLiveCallBlocking || isSavingManualCall}
                        className="mobile-touch mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[var(--b-600)] to-[var(--c-600)] px-3 py-3 text-xs font-black text-white shadow-md shadow-[color:var(--b-200)] transition active:scale-[0.98] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {isRedialingThis ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <PhoneForwarded className="h-4 w-4" />
                        )}
                        {isRedialingThis ? t.redialing : t.redial}
                      </button>
                    )}

                    {log.notes && (
                      <p className="mt-3 line-clamp-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
                        {log.notes}
                      </p>
                    )}
                  </motion.div>
                );
              })}
                </>
              )}
            </div>
          </div>

          <ManualWhatsAppBox
            defaultPhone={manualWhatsAppDefaultPhone}
            leadId={activeCall?.lead.id}
            agentId={agentProfile.username}
            agentName={agentProfile.displayName}
            customerName={manualWhatsAppCustomerName}
            brand={CALL_CENTER_BRAND}
          />

          <div className="mt-3 hidden items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 sm:mt-4 sm:flex sm:rounded-[1.35rem] sm:px-4 sm:py-3">
            <div className="rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 p-2 text-white shadow-sm">
              <MessageCircle className="h-4 w-4" />
            </div>
            <p className="text-xs font-semibold leading-6 text-emerald-900">{t.whatsAppAutoStatus}</p>
          </div>
        </motion.div>
      </section>

      {(canHangUp || (activeCall?.endedAt && wrapUpSecondsLeft > 0)) && (
        <div className="fixed inset-x-0 bottom-0 z-[99990] border-t border-[var(--b-200)] bg-white/95 px-4 py-3 shadow-[0_-10px_40px_rgba(15,23,42,0.12)] backdrop-blur-md pb-safe xl:hidden">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-slate-500">
                {activeCall?.lead.name || t.currentCall}
              </p>
              <p className="font-mono text-2xl font-black text-slate-900" dir="ltr">
                {formatDuration(elapsedSeconds)}
              </p>
            </div>
            {canHangUp && (
              <button
                type="button"
                onClick={handleHangupCall}
                className="mobile-touch inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-5 py-3.5 text-sm font-black text-rose-700 transition active:scale-[0.98]"
              >
                <PhoneOff className="h-4 w-4" />
                {t.hangUp}
              </button>
            )}
          </div>
          {activeCall?.endedAt && wrapUpSecondsLeft > 0 && (
            <p className="mt-2 text-center text-xs font-bold text-sky-800">
              {t.wrapUpRemaining(wrapUpSecondsLeft)}
            </p>
          )}
        </div>
      )}

    </div>
  );
}
