"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  Headphones,
  MessageCircle,
  PauseCircle,
  PhoneCall,
  PhoneIncoming,
  PlayCircle,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  UserRoundCog,
  X,
} from "lucide-react";
import {
  CALL_CENTER_AGENT_PROFILES,
  type CallCenterAgentProfile,
} from "@/lib/call-center-agents";
import { useLanguage } from "@/context/LanguageContext";

type CallCenterRegion = "egypt" | "ksa";

type ManagedAgent = CallCenterAgentProfile & {
  region: CallCenterRegion;
  teamName: string;
  status: "Active" | "Paused";
  supervisor: string;
  notes: string;
};

type CallCenterUsersControlProps = {
  region: CallCenterRegion;
};

type CallLogRow = {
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
};

type WhatsAppConversation = {
  phone: string;
  lastMessage: string;
  lastDirection: string;
  lastAt: string;
  messageCount: number;
  inboundCount: number;
  outboundCount: number;
};

type WhatsAppThreadMessage = {
  id: string;
  customer_phone: string;
  body: string;
  created_at: string;
  direction: string;
  status?: string | null;
};

type AgentSummary = {
  stats: {
    totalCalls: number;
    todayCalls: number;
    answeredCalls: number;
    missedCalls: number;
    receivedCalls: number;
    whatsAppConversations: number;
  };
  recentCalls: CallLogRow[];
  whatsAppConversations: WhatsAppConversation[];
  partial?: boolean;
};

type PbxRecording = {
  id: string;
  callId?: string;
  caller?: string;
  callee?: string;
  extension?: string;
  startedAt?: string;
  durationSeconds?: number;
  audioUrl?: string;
  downloadUrl?: string;
};

type PbxRecordingsResult = {
  configured: boolean;
  recordings: PbxRecording[];
  strategy?: {
    source: string;
    requiredEnv: string[];
    expectedQuery: string;
    playback: string;
  };
};

const regionCopy = {
  egypt: {
    ar: {
      title: "متابعة يوزرات كول سنتر مصر - سند",
      subtitle:
        "اختار اليوزر أو الاسم لمراجعة المكالمات، الردود، الوارد، محادثات الواتساب، وتسجيلات PBX الخاصة به.",
      badge: "SANAD EGYPT USERS",
      teamName: "Sanad Egypt",
      supervisor: "CRM Admin",
    },
    en: {
      title: "Sanad Egypt Call Center Users",
      subtitle:
        "Select an agent to review calls, answered and missed activity, inbound calls, WhatsApp follow-up, and PBX recordings.",
      badge: "SANAD EGYPT USERS",
      teamName: "Sanad Egypt",
      supervisor: "CRM Admin",
    },
    href: "/dashboard/call-center-egy",
    agentUsernames: ["m_4058", "m_748"],
    accent: "teal",
  },
  ksa: {
    ar: {
      title: "متابعة يوزرات كول سنتر بيردي وميليسا",
      subtitle:
        "اختار اليوزر أو الاسم لمراجعة المكالمات، الردود، الوارد، محادثات الواتساب، وتسجيلات PBX لوكلاء بيردي وميليسا.",
      badge: "BIRDIE & MELSYA USERS",
      teamName: "Birdie & Melsya",
      supervisor: "CRM Admin",
      workspace: "فتح صفحة بيردي",
    },
    en: {
      title: "Birdie & Melsya Call Center Users",
      subtitle:
        "Select an agent to review calls, answered and missed activity, inbound calls, WhatsApp follow-up, and PBX recordings.",
      badge: "BIRDIE & MELSYA USERS",
      teamName: "Birdie & Melsya",
      supervisor: "CRM Admin",
      workspace: "Open Birdie Workspace",
    },
    href: "/dashboard/agent",
    agentUsernames: ["m_5000"],
    accent: "blue",
  },
} as const;

function getDateInputValue(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 10);
}

function buildInitialAgents(region: CallCenterRegion): ManagedAgent[] {
  const config = regionCopy[region];

  return config.agentUsernames.map((username) => {
    const profile = CALL_CENTER_AGENT_PROFILES[username];
    return {
      ...profile,
      region,
      teamName: config.en.teamName,
      status: "Active" as const,
      supervisor: config.en.supervisor,
      notes: "Mapped to the live call-center workspace.",
    };
  });
}

function getStorageKey(region: CallCenterRegion) {
  return `megamatrix_${region}_call_center_users_v1`;
}

function formatDuration(seconds?: number | null) {
  const total = Math.max(0, Number(seconds || 0));
  const minutes = Math.floor(total / 60).toString().padStart(2, "0");
  const rest = (total % 60).toString().padStart(2, "0");
  return `${minutes}:${rest}`;
}

function formatDisposition(value: string | null | undefined) {
  return String(value || "غير محدد");
}

/** CDR-style bucket for a call: answered / no_answer / busy / other. */
function callDispositionCategory(call: { disposition: string | null; status: string }) {
  const d = String(call.disposition || "").toLowerCase();
  const s = String(call.status || "").toLowerCase();
  const hay = `${d} ${s}`;
  if (hay.includes("no answer") || hay.includes("noanswer") || hay.includes("no_answer")) return "no_answer";
  if (hay.includes("busy")) return "busy";
  if (
    hay.includes("interested") ||
    hay.includes("handled") ||
    hay.includes("answer") ||
    hay.includes("completed") ||
    hay.includes("converted") ||
    hay.includes("sale") ||
    hay.includes("received")
  ) {
    return "answered";
  }
  return "other";
}

const CALL_FILTERS: Array<{ key: "all" | "answered" | "no_answer" | "busy"; ar: string; en: string }> = [
  { key: "all", ar: "الكل", en: "All" },
  { key: "answered", ar: "تم الرد", en: "Answered" },
  { key: "no_answer", ar: "لا رد", en: "No Answer" },
  { key: "busy", ar: "مشغول", en: "Busy" },
];

function formatCallPhoneLabel(phone: string, isAr: boolean) {
  const value = String(phone || "").trim();
  if (value.toLowerCase() === "iax_user") {
    return "New Donor";
  }
  return value || "-";
}

function formatCallPhoneHint(phone: string, routedNumber: string, isAr: boolean) {
  const value = String(phone || "").trim();
  if (value.toLowerCase() === "iax_user") {
    return isAr ? "مكالمة واردة من ربط السنتر" : "Inbound Sanad call";
  }
  return routedNumber ? `${isAr ? "المسار" : "Route"}: ${routedNumber}` : "";
}

function isInboundCallLog(call: CallLogRow) {
  return (
    String(call.status || "").toLowerCase() === "inbound" ||
    String(call.routed_number || "").toUpperCase().startsWith("IN:") ||
    String(call.phone_number || "").toLowerCase() === "iax_user"
  );
}

export function CallCenterUsersControl({ region }: CallCenterUsersControlProps) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const copy = regionCopy[region][language];
  const config = regionCopy[region];
  const [agents, setAgents] = useState<ManagedAgent[]>(() => buildInitialAgents(region));
  const [query, setQuery] = useState("");
  const [selectedUsername, setSelectedUsername] = useState("");
  const [reportDate, setReportDate] = useState(getDateInputValue());
  const [summary, setSummary] = useState<AgentSummary | null>(null);
  const [callFilter, setCallFilter] = useState<"all" | "answered" | "no_answer" | "busy">("all");
  // Recordings filter: only show calls that were actually answered (have a real
  // duration in seconds), not the 00:00 ones. Default ON.
  const [recordingsAnsweredOnly, setRecordingsAnsweredOnly] = useState(true);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [pbxResult, setPbxResult] = useState<PbxRecordingsResult | null>(null);
  const [isLoadingPbx, setIsLoadingPbx] = useState(false);
  const [activeConversation, setActiveConversation] = useState<WhatsAppConversation | null>(null);
  const [threadMessages, setThreadMessages] = useState<WhatsAppThreadMessage[]>([]);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [draft, setDraft] = useState({
    username: "",
    displayName: "",
    extension: "",
    suiteCrmUserId: "",
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(getStorageKey(region));
      if (saved) {
        const parsed = JSON.parse(saved) as ManagedAgent[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setAgents(parsed);
          setSelectedUsername((current) => current || parsed[0]?.username || "");
          return;
        }
      }
    } catch {
      // keep defaults
    }

    const defaults = buildInitialAgents(region);
    setAgents(defaults);
    setSelectedUsername(defaults[0]?.username || "");
  }, [region]);

  useEffect(() => {
    window.localStorage.setItem(getStorageKey(region), JSON.stringify(agents));
  }, [agents, region]);

  const filteredAgents = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return agents;

    return agents.filter((agent) =>
      [agent.username, agent.displayName, agent.extension, agent.suiteCrmUserId || "", agent.teamName]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [agents, query]);

  const selectedAgent = useMemo(
    () => agents.find((agent) => agent.username === selectedUsername) || agents[0] || null,
    [agents, selectedUsername],
  );

  const teamStats = useMemo(
    () => ({
      total: agents.length,
      active: agents.filter((agent) => agent.status === "Active").length,
      paused: agents.filter((agent) => agent.status === "Paused").length,
      mapped: agents.filter((agent) => Boolean(agent.suiteCrmUserId)).length,
    }),
    [agents],
  );

  const callCounts = useMemo(() => {
    const calls = summary?.recentCalls || [];
    const c = { all: calls.length, answered: 0, no_answer: 0, busy: 0 };
    for (const call of calls) {
      const cat = callDispositionCategory(call);
      if (cat === "answered") c.answered += 1;
      else if (cat === "no_answer") c.no_answer += 1;
      else if (cat === "busy") c.busy += 1;
    }
    return c;
  }, [summary?.recentCalls]);

  const filteredCalls = useMemo(() => {
    const calls = summary?.recentCalls || [];
    if (callFilter === "all") return calls;
    return calls.filter((call) => callDispositionCategory(call) === callFilter);
  }, [summary?.recentCalls, callFilter]);

  // Recordings that represent a real answered call (duration > 0). When the
  // "answered only" filter is on we hide the 00:00 entries.
  const allRecordings = pbxResult?.recordings || [];
  const answeredRecordingsCount = useMemo(
    () => allRecordings.filter((r) => Number(r.durationSeconds || 0) > 0).length,
    [allRecordings],
  );
  const shownRecordings = useMemo(
    () =>
      recordingsAnsweredOnly
        ? allRecordings.filter((r) => Number(r.durationSeconds || 0) > 0)
        : allRecordings,
    [allRecordings, recordingsAnsweredOnly],
  );

  const accentClasses =
    config.accent === "blue"
      ? {
          border: "border-blue-300/25",
          panel: "bg-blue-50 text-blue-800",
          button: "border-blue-300/50 bg-blue-50 text-blue-800 hover:bg-blue-100",
          solid: "bg-blue-600 text-white hover:bg-blue-700",
          text: "text-blue-700",
        }
      : {
          border: "border-teal-300/25",
          panel: "bg-teal-50 text-teal-800",
          button: "border-teal-300/50 bg-teal-50 text-teal-800 hover:bg-teal-100",
          solid: "bg-teal-600 text-white hover:bg-teal-700",
          text: "text-teal-700",
        };

  const loadSummary = useCallback(async () => {
    if (!selectedAgent?.username) return;

    try {
      setIsLoadingSummary(true);
      setSummaryError(null);
      const params = new URLSearchParams({
        region,
        agent_username: selectedAgent.username,
        date: reportDate,
      });
      const response = await fetch(`/api/call-center/agent-summary?${params.toString()}`, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        throw new Error(result.error || "Failed to load agent summary");
      }
      setSummary(result as AgentSummary);
    } catch (error: unknown) {
      setSummary(null);
      setSummaryError(error instanceof Error ? error.message : "Failed to load agent summary");
    } finally {
      setIsLoadingSummary(false);
    }
  }, [region, reportDate, selectedAgent?.username]);

  const loadPbxRecordings = useCallback(async () => {
    if (!selectedAgent?.username) return;

    try {
      setIsLoadingPbx(true);
      const params = new URLSearchParams({
        region,
        agent_username: selectedAgent.username,
        extension: selectedAgent.extension || "",
        date: reportDate,
      });
      const response = await fetch(`/api/pbx/call-recordings?${params.toString()}`, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.error || "PBX load failed");
      setPbxResult(result as PbxRecordingsResult);
    } catch {
      setPbxResult({
        configured: false,
        recordings: [],
        strategy: {
          source: "PBX recordings API is not reachable",
          requiredEnv: ["PBX_RECORDINGS_API_URL", "PBX_RECORDINGS_API_TOKEN"],
          expectedQuery: "agent_username, extension, date, region",
          playback: "Return audioUrl/downloadUrl for playback and download",
        },
      });
    } finally {
      setIsLoadingPbx(false);
    }
  }, [region, reportDate, selectedAgent?.extension, selectedAgent?.username]);

  useEffect(() => {
    void loadSummary();
    void loadPbxRecordings();
  }, [loadPbxRecordings, loadSummary]);

  function updateAgent(username: string, patch: Partial<ManagedAgent>) {
    setAgents((current) =>
      current.map((agent) => (agent.username === username ? { ...agent, ...patch } : agent)),
    );
  }

  function addAgent() {
    const username = draft.username.trim().toLowerCase();
    if (!username || agents.some((agent) => agent.username === username)) return;

    const nextAgent: ManagedAgent = {
      username,
      displayName: draft.displayName.trim() || username,
      suiteCrmUserId: draft.suiteCrmUserId.trim() || null,
      suiteCrmAssignedAliases: [],
      extension: draft.extension.trim(),
      region,
      teamName: copy.teamName,
      status: "Active",
      supervisor: copy.supervisor,
      notes: "Added from CRM user control.",
    };

    setAgents((current) => [nextAgent, ...current]);
    setSelectedUsername(username);
    setDraft({ username: "", displayName: "", extension: "", suiteCrmUserId: "" });
  }

  function resetDefaults() {
    const defaults = buildInitialAgents(region);
    setAgents(defaults);
    setSelectedUsername(defaults[0]?.username || "");
  }

  async function openConversation(conversation: WhatsAppConversation) {
    try {
      setActiveConversation(conversation);
      setThreadMessages([]);
      setIsLoadingThread(true);
      const response = await fetch(
        `/api/whatsapp/history/messages?phone=${encodeURIComponent(conversation.phone)}&brand=${
          region === "ksa" ? "birdie" : "sanad"
        }`,
        { cache: "no-store" },
      );
      const result = await response.json();
      setThreadMessages(Array.isArray(result.messages) ? result.messages : []);
    } finally {
      setIsLoadingThread(false);
    }
  }

  return (
    <div className="space-y-6 text-slate-900" dir={isAr ? "rtl" : "ltr"}>
      <section
        className={`relative overflow-hidden rounded-3xl border ${accentClasses.border} bg-white/90 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.08)] backdrop-blur-xl`}
      >
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p
              className={`mb-4 inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] ${accentClasses.border} ${accentClasses.panel}`}
            >
              <UserRoundCog className="h-3.5 w-3.5" />
              {copy.badge}
            </p>
            <h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-5xl">
              {copy.title}
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-600">{copy.subtitle}</p>
          </div>

          <button
            type="button"
            onClick={() => {
              void loadSummary();
              void loadPbxRecordings();
            }}
            className={`inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-black transition hover:-translate-y-0.5 ${accentClasses.solid}`}
          >
            <RefreshCw className="h-4 w-4" />
            {isAr ? "تحديث البيانات" : "Refresh Data"}
          </button>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-4">
        {[
          { label: isAr ? "إجمالي اليوزرات" : "Total Users", value: teamStats.total, icon: UserRoundCog },
          { label: isAr ? "نشط" : "Active", value: teamStats.active, icon: CheckCircle2 },
          { label: isAr ? "متوقف" : "Paused", value: teamStats.paused, icon: PauseCircle },
          { label: isAr ? "مرتبط CRM" : "CRM Mapped", value: teamStats.mapped, icon: ShieldCheck },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className={`rounded-3xl border p-5 backdrop-blur-xl ${accentClasses.border} ${accentClasses.panel}`}
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-[0.16em] opacity-80">
                  {item.label}
                </p>
                <Icon className="h-5 w-5" />
              </div>
              <p className="mt-5 font-mono text-4xl font-black text-slate-950">{item.value}</p>
            </div>
          );
        })}
      </section>

      {(
        <>
          <section className="grid overflow-hidden rounded-3xl border border-slate-200 bg-white/95 shadow-[0_22px_60px_rgba(15,23,42,0.07)] lg:grid-cols-[390px_1fr]">
            <div className="space-y-4 border-b border-slate-200 bg-gradient-to-br from-teal-50 via-white to-sky-50 p-5 lg:border-b-0 lg:border-e">
              <label className="block">
                <span className="mb-2 block text-xs font-black text-slate-600">
                  {isAr ? "اختيار اليوزر أو الاسم" : "Select user or name"}
                </span>
                <select
                  value={selectedAgent?.username || ""}
                  onChange={(event) => setSelectedUsername(event.target.value)}
                  className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-900 outline-none focus:border-teal-400"
                >
                  {agents.map((agent) => (
                    <option key={agent.username} value={agent.username}>
                      {agent.displayName} - {agent.username}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-black text-slate-600">
                  {isAr ? "تاريخ اليوم / التقرير" : "Report date"}
                </span>
                <input
                  type="date"
                  value={reportDate}
                  onChange={(event) => setReportDate(event.target.value || getDateInputValue())}
                  className="h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 font-bold text-slate-900 outline-none focus:border-teal-400"
                />
              </label>

              {selectedAgent && (
                <div className="rounded-3xl border border-teal-200 bg-white p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-black text-slate-950">{selectedAgent.displayName}</p>
                      <p className="mt-1 font-mono text-sm font-bold text-teal-800">
                        {selectedAgent.username} | EXT {selectedAgent.extension || "-"}
                      </p>
                    </div>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-black text-emerald-800">
                      {selectedAgent.status}
                    </span>
                  </div>
                  <p className="mt-3 text-xs font-semibold leading-6 text-slate-600">
                    {isAr
                      ? "كل الأرقام هنا من سجلات مكالمات سند ومحادثات الواتساب المرتبطة بأرقام هذا اليوزر."
                      : "Metrics are loaded from Sanad call logs and WhatsApp conversations linked to this agent's numbers."}
                  </p>
                </div>
              )}
            </div>

            <div className="p-5">
              {summaryError && (
                <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700">
                  {summaryError}
                </div>
              )}

              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="text-xl font-black text-slate-950">
                    {isAr ? "ملخص أداء اليوزر" : "Agent performance summary"}
                  </h2>
                  <p className="mt-1 text-xs font-semibold text-slate-500">
                    {isAr
                      ? "بيانات اليوم المختار (المكالمات الصادرة والواردة والتسجيلات) — عدا \"إجمالي المكالمات\" فهو كل السجل"
                      : "Data for the selected date (outbound, inbound & recordings) — except \"Total calls\" which is all-time"}
                  </p>
                </div>
                <span className="w-fit rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-black text-slate-700">
                  {reportDate}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
                {[
                  {
                    label: isAr ? "إجمالي المكالمات" : "Total calls",
                    value: summary?.stats.totalCalls ?? 0,
                    icon: BarChart3,
                  },
                  {
                    label: isAr ? "مكالمات اليوم" : "Today calls",
                    value: summary?.stats.todayCalls ?? 0,
                    icon: Clock3,
                  },
                  {
                    label: isAr ? "تم الرد عليها" : "Answered",
                    value: summary?.stats.answeredCalls ?? 0,
                    icon: CheckCircle2,
                  },
                  {
                    label: isAr ? "لم يتم الرد" : "Missed",
                    value: summary?.stats.missedCalls ?? 0,
                    icon: X,
                  },
                  {
                    label: isAr ? "المكالمات المتسلمة" : "Inbound",
                    value: summary?.stats.receivedCalls ?? 0,
                    icon: PhoneIncoming,
                  },
                  {
                    label: isAr ? "محادثات واتساب" : "WhatsApp chats",
                    value: summary?.stats.whatsAppConversations ?? 0,
                    icon: MessageCircle,
                  },
                ].map((item, index) => {
                  const Icon = item.icon;
                  const metricHints = isAr
                    ? [
                        "كل المكالمات المحفوظة",
                        "حسب تاريخ التقرير",
                        "مكالمات لها مدة أو نتيجة ناجحة",
                        "لا رد أو مشغول",
                        "مكالمات متسلمة للوكيل",
                        "محادثات مرتبطة بالأرقام",
                      ]
                    : [
                        "All saved calls",
                        "Selected report date",
                        "Connected or handled calls",
                        "No answer or busy",
                        "Received by the agent",
                        "Linked conversations",
                      ];
                  const metricHint = metricHints[index] || metricHints[0];
                  return (
                    <div key={item.label} className="min-h-[132px] rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-black leading-5 text-slate-700">{item.label}</p>
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-teal-100 bg-teal-50 text-teal-700">
                          <Icon className="h-4 w-4" />
                        </span>
                      </div>
                      <p className="mt-4 font-mono text-4xl font-black text-slate-950">
                        {isLoadingSummary ? "..." : item.value}
                      </p>
                      <p className="mt-2 text-[11px] font-semibold leading-5 text-slate-500">
                        {metricHint}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
            <div className="rounded-3xl border border-slate-200 bg-white/90 p-5 shadow-[0_22px_60px_rgba(15,23,42,0.07)]">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black text-slate-950">
                    {isAr ? "آخر المكالمات" : "Recent calls"}
                  </h2>
                  <p className="mt-1 text-xs font-semibold text-slate-500">
                    {isAr ? "عرض آخر 40 مكالمة محفوظة لهذا اليوزر" : "Latest 40 saved calls for this agent"}
                  </p>
                </div>
                <PhoneCall className="h-5 w-5 text-teal-700" />
              </div>

              {/* CDR-style disposition filter */}
              <div className="mb-4 flex flex-wrap gap-2">
                {CALL_FILTERS.map((f) => {
                  const count = callCounts[f.key];
                  const isActive = callFilter === f.key;
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setCallFilter(f.key)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        isActive
                          ? f.key === "answered"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : f.key === "no_answer"
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : f.key === "busy"
                                ? "border-rose-300 bg-rose-50 text-rose-800"
                                : "border-slate-300 bg-slate-100 text-slate-800"
                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"
                      }`}
                    >
                      {isAr ? f.ar : f.en}
                      <span className="rounded-full bg-black/5 px-1.5 py-0.5 text-[10px] font-black">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="max-h-[520px] overflow-y-auto rounded-2xl border border-slate-200">
                {filteredCalls.length === 0 ? (
                  <div className="p-8 text-center text-sm font-semibold text-slate-500">
                    {isLoadingSummary ? (isAr ? "جاري التحميل..." : "Loading...") : isAr ? "لا توجد مكالمات" : "No calls found"}
                  </div>
                ) : (
                  <table className="w-full min-w-[860px] text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-3 text-start">{isAr ? "الرقم" : "Phone"}</th>
                        <th className="px-4 py-3 text-start">{isAr ? "اتجاه المكالمة" : "Direction"}</th>
                        <th className="px-4 py-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                        <th className="px-4 py-3 text-start">{isAr ? "النتيجة" : "Disposition"}</th>
                        <th className="px-4 py-3 text-start">{isAr ? "المدة" : "Duration"}</th>
                        <th className="px-4 py-3 text-start">{isAr ? "التاريخ" : "Date"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCalls.map((call) => {
                        const inboundCall = isInboundCallLog(call);
                        const DirectionIcon = inboundCall ? PhoneIncoming : ArrowUpRight;

                        return (
                          <tr key={call.id} className="border-t border-slate-200">
                            <td className="px-4 py-3 text-slate-950" dir="ltr">
                              <div className="font-mono font-black">
                                {formatCallPhoneLabel(call.phone_number, isAr)}
                              </div>
                              {formatCallPhoneHint(call.phone_number, call.routed_number, isAr) && (
                                <div className="mt-1 text-[11px] font-semibold text-slate-500">
                                  {formatCallPhoneHint(call.phone_number, call.routed_number, isAr)}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-black ${
                                  inboundCall
                                    ? "border-violet-200 bg-violet-50 text-violet-800"
                                    : "border-teal-200 bg-teal-50 text-teal-800"
                                }`}
                              >
                                <DirectionIcon className="h-3.5 w-3.5" />
                                {inboundCall ? (isAr ? "مستلمة" : "Received") : isAr ? "مرسلة" : "Sent"}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span className="rounded-full border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-800">
                                {call.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-700">{formatDisposition(call.disposition)}</td>
                            <td className="px-4 py-3 font-mono font-bold text-slate-700">
                              {formatDuration(call.duration_seconds)}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-500">
                              {new Date(call.started_at).toLocaleString(isAr ? "ar-EG" : "en-GB")}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <div className="rounded-3xl border border-emerald-200 bg-white/90 p-5 shadow-[0_22px_60px_rgba(15,23,42,0.07)]">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black text-slate-950">
                    {isAr ? "محادثات الواتساب للمتابعة" : "WhatsApp follow-up"}
                  </h2>
                  <p className="mt-1 text-xs font-semibold text-slate-500">
                    {isAr ? "اضغط على المحادثة لعرض الرسائل" : "Open a conversation to review messages"}
                  </p>
                </div>
                <MessageCircle className="h-5 w-5 text-emerald-700" />
              </div>

              <div className="max-h-[520px] space-y-3 overflow-y-auto">
                {(summary?.whatsAppConversations || []).length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-emerald-200 p-8 text-center text-sm font-semibold text-slate-500">
                    {isLoadingSummary ? (isAr ? "جاري التحميل..." : "Loading...") : isAr ? "لا توجد محادثات واتساب مرتبطة" : "No linked WhatsApp conversations"}
                  </div>
                ) : (
                  (summary?.whatsAppConversations || []).map((conversation) => (
                    <button
                      key={conversation.phone}
                      type="button"
                      onClick={() => void openConversation(conversation)}
                      className="w-full rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-start transition hover:bg-emerald-50"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-mono text-base font-black text-slate-950" dir="ltr">
                            {conversation.phone}
                          </p>
                          <p className="mt-2 line-clamp-2 text-sm text-slate-700">
                            {conversation.lastMessage || "(no text)"}
                          </p>
                        </div>
                        <span className="rounded-full bg-white px-2.5 py-1 text-xs font-black text-emerald-800">
                          {conversation.messageCount}
                        </span>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-bold text-slate-600">
                        <span>{isAr ? "وارد" : "Inbound"}: {conversation.inboundCount}</span>
                        <span>{isAr ? "صادر" : "Outbound"}: {conversation.outboundCount}</span>
                        <span>{new Date(conversation.lastAt).toLocaleString(isAr ? "ar-EG" : "en-GB")}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-sky-200 bg-white/90 p-5 shadow-[0_22px_60px_rgba(15,23,42,0.07)]">
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-black text-sky-800">
                  <Radio className="h-3.5 w-3.5" />
                  PBX RECORDINGS
                </p>
                <h2 className="mt-3 text-xl font-black text-slate-950">
                  {isAr ? "تسجيلات المكالمات الخاصة باليوزر" : "Agent call recordings"}
                </h2>
                <p className="mt-1 text-xs font-semibold leading-6 text-slate-500">
                  {isAr
                    ? "القسم ده جاهز للربط مع نظام تسجيلات PBX. عند إضافة API التسجيلات هيظهر المشغل والتحميل هنا."
                    : "This section is ready for the PBX recordings API. Once configured, playback and downloads appear here."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {/* Filter: only calls that were actually answered (have a duration). */}
                <div className="inline-flex rounded-2xl border border-sky-200 bg-sky-50 p-1">
                  <button
                    type="button"
                    onClick={() => setRecordingsAnsweredOnly(true)}
                    className={`rounded-xl px-3 py-2 text-xs font-black transition ${
                      recordingsAnsweredOnly ? "bg-sky-600 text-white shadow" : "text-sky-800 hover:bg-sky-100"
                    }`}
                  >
                    {isAr ? `مُجاب عليها (${answeredRecordingsCount})` : `Answered (${answeredRecordingsCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecordingsAnsweredOnly(false)}
                    className={`rounded-xl px-3 py-2 text-xs font-black transition ${
                      !recordingsAnsweredOnly ? "bg-sky-600 text-white shadow" : "text-sky-800 hover:bg-sky-100"
                    }`}
                  >
                    {isAr ? `الكل (${allRecordings.length})` : `All (${allRecordings.length})`}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void loadPbxRecordings()}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-black text-sky-800 transition hover:bg-sky-100"
                >
                  <RefreshCw className={`h-4 w-4 ${isLoadingPbx ? "animate-spin" : ""}`} />
                  {isAr ? "تحديث التسجيلات" : "Refresh recordings"}
                </button>
              </div>
            </div>

            {!pbxResult?.configured && (
              <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold leading-6 text-amber-900">
                {isAr
                  ? "لم يتم ربط API تسجيلات PBX بعد. المطلوب ضبط PBX_RECORDINGS_API_URL و PBX_RECORDINGS_API_TOKEN."
                  : "PBX recordings API is not configured yet. Set PBX_RECORDINGS_API_URL and PBX_RECORDINGS_API_TOKEN."}
              </div>
            )}

            <div className="grid gap-3 lg:grid-cols-2">
              {shownRecordings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-sky-200 p-8 text-center text-sm font-semibold text-slate-500 lg:col-span-2">
                  {isLoadingPbx
                    ? (isAr ? "جاري تحميل التسجيلات..." : "Loading recordings...")
                    : recordingsAnsweredOnly && allRecordings.length > 0
                      ? (isAr
                          ? "لا توجد مكالمات مُجاب عليها (كل التسجيلات مدتها 00:00). اضغط \"الكل\" لعرضها."
                          : "No answered calls (all recordings are 00:00). Click \"All\" to see them.")
                      : isAr
                        ? "لا توجد تسجيلات معروضة حاليا"
                        : "No recordings available yet"}
                </div>
              ) : (
                shownRecordings.map((recording) => (
                  <div key={recording.id} className="rounded-2xl border border-sky-200 bg-sky-50/60 p-4">
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-black text-slate-950">{recording.callId || recording.id}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {recording.caller || "-"} → {recording.callee || "-"} | {formatDuration(recording.durationSeconds)}
                        </p>
                      </div>
                      <PlayCircle className="h-5 w-5 text-sky-700" />
                    </div>
                    {recording.audioUrl && (
                      <audio controls src={recording.audioUrl} className="w-full" />
                    )}
                    {recording.downloadUrl && (
                      <a
                        href={recording.downloadUrl}
                        download
                        className="mt-3 inline-flex items-center gap-2 rounded-xl border border-sky-200 bg-white px-3 py-2 text-xs font-black text-sky-800"
                      >
                        <ArrowDownToLine className="h-4 w-4" />
                        {isAr ? "تحميل التسجيل" : "Download"}
                      </a>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      )}

      {/* Agent-management table removed — both regions use the monitoring dashboard only. */}
      {false && (
      <section className="rounded-3xl border border-slate-200/80 bg-white/90 p-5 shadow-[0_22px_60px_rgba(15,23,42,0.07)] backdrop-blur-xl">
        <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <label className="relative block lg:w-[420px]">
            <Search
              className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 ${isAr ? "right-4" : "left-4"} ${accentClasses.text}`}
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={isAr ? "بحث باليوزرنيم أو الاسم أو الداخلي..." : "Search username, name, extension..."}
              className={`h-12 w-full rounded-2xl border border-slate-200 bg-white ${isAr ? "pr-11 pl-4" : "pl-11 pr-4"} text-sm text-slate-900 outline-none transition focus:border-teal-400`}
            />
          </label>
          <button
            type="button"
            onClick={resetDefaults}
            className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-700 transition hover:bg-white"
          >
            <RefreshCw className="h-4 w-4" />
            {isAr ? "استرجاع الافتراضي" : "Reset Defaults"}
          </button>
        </div>

        <div className="mb-5 grid gap-3 rounded-3xl border border-slate-200 bg-slate-50/80 p-4 md:grid-cols-5">
          {[
            ["username", isAr ? "اليوزرنيم" : "Username"],
            ["displayName", isAr ? "اسم الوكيل" : "Agent Name"],
            ["extension", isAr ? "الداخلي" : "Extension"],
            ["suiteCrmUserId", "SuiteCRM ID"],
          ].map(([key, label]) => (
            <label key={key} className="text-xs font-bold text-slate-600">
              {label}
              <input
                value={draft[key as keyof typeof draft]}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, [key]: event.target.value }))
                }
                className="mt-2 h-11 w-full rounded-2xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-cyan-300/50"
              />
            </label>
          ))}
          <button
            type="button"
            onClick={addAgent}
            className={`mt-auto inline-flex h-11 items-center justify-center gap-2 rounded-2xl border px-4 text-sm font-black transition ${accentClasses.button}`}
          >
            <Plus className="h-4 w-4" />
            {isAr ? "إضافة" : "Add"}
          </button>
        </div>

        <div className="overflow-hidden rounded-3xl border border-slate-200">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-[0.12em] text-slate-500">
                <tr>
                  <th className="px-5 py-4 text-start">{isAr ? "اليوزر" : "User"}</th>
                  <th className="px-5 py-4 text-start">{isAr ? "الفريق" : "Team"}</th>
                  <th className="px-5 py-4 text-start">{isAr ? "الاتصال" : "Calling"}</th>
                  <th className="px-5 py-4 text-start">SuiteCRM</th>
                  <th className="px-5 py-4 text-start">{isAr ? "الحالة" : "Status"}</th>
                  <th className="px-5 py-4 text-start">{isAr ? "ملاحظات" : "Notes"}</th>
                </tr>
              </thead>
              <tbody>
                {filteredAgents.map((agent) => (
                  <tr
                    key={agent.username}
                    onClick={() => setSelectedUsername(agent.username)}
                    className={`cursor-pointer border-t border-slate-200 transition hover:bg-slate-50 ${
                      selectedAgent?.username === agent.username ? "bg-teal-50/70" : ""
                    }`}
                  >
                    <td className="px-5 py-4">
                      <p className="font-black text-slate-950">{agent.displayName}</p>
                      <p className="mt-1 font-mono text-xs text-slate-500">{agent.username}</p>
                    </td>
                    <td className="px-5 py-4">
                      <input
                        value={agent.teamName}
                        onChange={(event) => updateAgent(agent.username, { teamName: event.target.value })}
                        onClick={(event) => event.stopPropagation()}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 outline-none focus:border-cyan-300/50"
                      />
                      <p className="mt-1 text-xs text-slate-500">{agent.supervisor}</p>
                    </td>
                    <td className="px-5 py-4">
                      <p className="font-mono text-base font-black text-slate-950">{agent.extension || "-"}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {isAr ? "مسار مباشر حسب اليوزرنيم" : "Direct route by username"}
                      </p>
                    </td>
                    <td className="px-5 py-4">
                      <input
                        value={agent.suiteCrmUserId || ""}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) =>
                          updateAgent(agent.username, {
                            suiteCrmUserId: event.target.value.trim() || null,
                          })
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-cyan-300/50"
                      />
                    </td>
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          updateAgent(agent.username, {
                            status: agent.status === "Active" ? "Paused" : "Active",
                          });
                        }}
                        className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black ${
                          agent.status === "Active"
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                            : "border-amber-300 bg-amber-50 text-amber-800"
                        }`}
                      >
                        {agent.status === "Active" ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : (
                          <PauseCircle className="h-4 w-4" />
                        )}
                        {agent.status}
                      </button>
                    </td>
                    <td className="px-5 py-4">
                      <textarea
                        value={agent.notes}
                        onClick={(event) => event.stopPropagation()}
                        onChange={(event) => updateAgent(agent.username, { notes: event.target.value })}
                        rows={2}
                        className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-900 outline-none focus:border-cyan-300/50"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          <Save className="h-4 w-4" />
          {isAr
            ? "أي تعديل يتم حفظه تلقائيا داخل المتصفح."
            : "Changes are saved automatically in the browser."}
        </div>
      </section>
      )}

      {activeConversation && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/55 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-3xl border border-emerald-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-emerald-100 px-5 py-4">
              <div>
                <p className="text-base font-black text-slate-950">
                  {isAr ? "محادثة واتساب" : "WhatsApp Conversation"}
                </p>
                <p className="font-mono text-xs text-slate-500" dir="ltr">
                  {activeConversation.phone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveConversation(null)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              {isLoadingThread ? (
                <div className="py-10 text-center text-sm font-bold text-slate-500">
                  {isAr ? "جاري تحميل المحادثة..." : "Loading conversation..."}
                </div>
              ) : threadMessages.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500">
                  {isAr ? "لا توجد رسائل" : "No messages"}
                </div>
              ) : (
                threadMessages.map((message) => {
                  const isInbound = message.direction === "inbound";
                  return (
                    <div key={message.id} className={`flex ${isInbound ? "justify-start" : "justify-end"}`}>
                      <div
                        className={`max-w-[85%] rounded-2xl border px-4 py-3 ${
                          isInbound
                            ? "border-violet-200 bg-violet-50"
                            : "border-emerald-200 bg-emerald-50"
                        }`}
                      >
                        <p className="mb-1 text-[11px] font-black text-slate-500">
                          {isInbound ? (isAr ? "وارد" : "Inbound") : isAr ? "صادر" : "Outbound"}
                        </p>
                        <p className="whitespace-pre-wrap text-sm leading-7 text-slate-900">
                          {message.body}
                        </p>
                        <p className="mt-2 text-[11px] text-slate-500">
                          {new Date(message.created_at).toLocaleString(isAr ? "ar-EG" : "en-GB")}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
