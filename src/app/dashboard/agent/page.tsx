"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BadgeCheck,
  CircleDot,
  Clock3,
  Headphones,
  Loader2,
  MapPin,
  MessageSquareText,
  PhoneCall,
  Radar,
  Send,
  Signal,
  Sparkles,
  TimerReset,
  UserRound,
} from "lucide-react";
import { motion } from "framer-motion";
import {
  resolveCallCenterAgentProfile,
  type CallCenterAgentProfile,
} from "@/lib/call-center-agents";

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
};

type ChatMessage = {
  id: string;
  leadId: string;
  author: "agent" | "system";
  text: string;
  timestamp: number;
};

type SipSession = {
  on: (event: string, callback: (...args: any[]) => void) => void;
  terminate: () => void;
  connection?: RTCPeerConnection;
};

type SipUa = {
  start: () => void;
  stop: () => void;
  on: (event: string, callback: (...args: any[]) => void) => void;
  call: (target: string, options: Record<string, unknown>) => SipSession;
  isConnected: () => boolean;
  sessions?: Record<string, SipSession>;
};

const dispositions = ["Interested", "No Answer", "Busy", "Call Back Later"];
const successfulDispositions = new Set(["Interested", "Handled"]);
const defaultAgentProfile = resolveCallCenterAgentProfile({ username: "m_5000" });

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function normalizeDialNumber(input: string): string {
  const digits = String(input || "").replace(/\D/g, "");

  if (!digits) return "";

  if (digits.startsWith("2")) {
    return digits;
  }

  if (digits.startsWith("0")) {
    return `2${digits.slice(1)}`;
  }

  return digits;
}

function mapCrmLead(record: any, index: number): Lead {
  const cityPool = ["Riyadh", "Jeddah", "Dammam"];
  const phone = record.phoneMobile || record.phoneWork || record.mobile || "";
  const description = record.description || record.notes || record.raw?.description || "";
  const status = record.status || "New";

  return {
    id: String(record.id || `suitecrm-${index}`),
    name: record.name || `${record.firstName ?? ""} ${record.lastName ?? ""}`.trim() || `Lead ${index + 1}`,
    city: record.city || cityPool[index % cityPool.length],
    priority: ["New", "Hot Lead", "Assigned"].includes(status) ? "High" : "Medium",
    phone,
    interest: description || record.accountName || status || "SuiteCRM customer record",
    status,
    description,
  };
}

export default function AgentCallCenterPage() {
  const uaRef = useRef<SipUa | null>(null);
  const currentSessionRef = useRef<SipSession | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [agentProfile, setAgentProfile] = useState<CallCenterAgentProfile>(defaultAgentProfile);
  const [agentExtension, setAgentExtension] = useState(defaultAgentProfile.extension);
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("Available");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [isLoadingLeads, setIsLoadingLeads] = useState(true);
  const [dialingLeadId, setDialingLeadId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [lastContactedLead, setLastContactedLead] = useState<Lead | null>(null);
  const [whatsappMessage, setWhatsappMessage] = useState("");
  const [manualCallNumber, setManualCallNumber] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callNotes, setCallNotes] = useState("");
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [sipStatus, setSipStatus] = useState("Connecting");
  const [isSipRegistered, setIsSipRegistered] = useState(false);
  const [callStatus, setCallStatus] = useState("Idle");
  const [callsMadeToday, setCallsMadeToday] = useState(0);
  const [connectedCalls, setConnectedCalls] = useState(0);
  const [isSavingDisposition, setIsSavingDisposition] = useState<string | null>(null);

  const connectedRatio = useMemo(() => {
    if (!callsMadeToday) return 0;
    return Math.round((connectedCalls / callsMadeToday) * 100);
  }, [callsMadeToday, connectedCalls]);

  const focusedChatLead = activeCall?.lead ?? lastContactedLead;
  const focusedChatMessages = useMemo(() => {
    if (!focusedChatLead) return [];
    return chatMessages.filter((message) => message.leadId === focusedChatLead.id);
  }, [chatMessages, focusedChatLead]);

  const agentHeaders = useMemo(
    () => ({
      "x-ops-username": agentProfile.username,
      "x-suitecrm-user-id": agentProfile.suiteCrmUserId || "",
      "x-agent-extension": agentExtension,
    }),
    [agentExtension, agentProfile.suiteCrmUserId, agentProfile.username],
  );

  useEffect(() => {
    const nextProfile = resolveCallCenterAgentProfile({
      username: window.localStorage.getItem("ops_matrix_username"),
      displayName: window.localStorage.getItem("ops_matrix_display_name"),
      suiteCrmUserId: window.localStorage.getItem("ops_matrix_suitecrm_user_id"),
      extension:
        window.localStorage.getItem("ops_matrix_cloud_extension") ||
        window.localStorage.getItem("ops_matrix_sip_extension"),
    });

    setAgentProfile(nextProfile);
    setAgentExtension(nextProfile.extension);

    return () => {
      currentSessionRef.current?.terminate?.();
      uaRef.current?.stop?.();
      currentSessionRef.current = null;
      uaRef.current = null;
    };
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadLeads = async () => {
      setIsLoadingLeads(true);
      try {
        const response = await fetch("/api/crm/leads?limit=500", {
          cache: "no-store",
          headers: agentHeaders,
        });
        if (!response.ok) throw new Error(`CRM request failed with ${response.status}`);

        const payload = await response.json();
        const nextLeads = Array.isArray(payload.leads)
          ? payload.leads.map(mapCrmLead).filter((lead: Lead) => lead.phone)
          : [];

        if (isMounted) setLeads(nextLeads);
      } catch (error) {
        console.warn("[Agent Cockpit] Unable to load SuiteCRM leads.", error);
        if (isMounted) setLeads([]);
      } finally {
        if (isMounted) setIsLoadingLeads(false);
      }
    };

    void loadLeads();
    return () => {
      isMounted = false;
    };
  }, [agentHeaders]);

  useEffect(() => {
    if (!activeCall || callStatus !== "Connected") {
      setElapsedSeconds(0);
      return;
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - activeCall.startedAt) / 1000));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [activeCall, callStatus]);

  useEffect(() => {
    const handleRegistrationStatus = (event: Event) => {
      const detail = (event as CustomEvent<{
        status?: string;
        extension?: string;
        registered?: boolean;
      }>).detail;

      setSipStatus(detail?.status || "Disconnected");
      setIsSipRegistered(Boolean(detail?.registered));
      if (detail?.extension) setAgentExtension(detail.extension);
    };

    const handleOutboundCallState = (event: Event) => {
      const detail = (event as CustomEvent<{
        state?: "Calling" | "Ringing" | "Connected" | "Ended" | "Failed";
        name?: string;
        ext?: string;
        message?: string;
      }>).detail;

      if (!detail?.state) return;

      setCallStatus(detail.state);
      setLastMessage(detail.message || detail.state);

      if (detail.state === "Calling" || detail.state === "Ringing") {
        setAgentStatus("Busy");
        setActiveCall({
          lead: {
            id: `sip-${detail.ext || Date.now()}`,
            name: detail.name || `Manual ${detail.ext || "Call"}`,
            city: "KSA",
            priority: "Medium",
            phone: detail.ext || "",
            interest: "Browser SIP outbound call",
            status: detail.state,
          },
          startedAt: Date.now(),
        });
      }

      if (detail.state === "Ringing") {
        setCallsMadeToday((current) => current + 1);
      }

      if (detail.state === "Connected") {
        setAgentStatus("Busy");
        setActiveCall((current) => ({
          lead:
            current?.lead || {
              id: `sip-${detail.ext || Date.now()}`,
              name: detail.name || `Manual ${detail.ext || "Call"}`,
              city: "KSA",
              priority: "Medium",
              phone: detail.ext || "",
              interest: "Browser SIP outbound call",
              status: detail.state,
            },
          startedAt: Date.now(),
        }));
      }

      if (detail.state === "Ended" || detail.state === "Failed") {
        setAgentStatus("Available");
        setDialingLeadId(null);
        setActiveCall(null);
      }
    };

    window.addEventListener("ops:sip-registration-status", handleRegistrationStatus);
    window.addEventListener("ops:sip-outbound-call-state", handleOutboundCallState);
    return () => {
      window.removeEventListener("ops:sip-registration-status", handleRegistrationStatus);
      window.removeEventListener("ops:sip-outbound-call-state", handleOutboundCallState);
    };
  }, []);

  const attachRemoteAudio = (session: SipSession) => {
    const tracks =
      session.connection
        ?.getReceivers()
        .map((receiver) => receiver.track)
        .filter(Boolean) ?? [];

    if (!tracks.length || !remoteAudioRef.current) return;

    remoteAudioRef.current.srcObject = new MediaStream(tracks as MediaStreamTrack[]);
    void remoteAudioRef.current.play().catch(() => undefined);
  };

  const requestBrowserSipCall = (inputNumber: string, displayName: string) => {
    if (!isSipRegistered) {
      setLastMessage("SIP is not registered. Please wait before calling.");
      return false;
    }

    const normalizedDialNumber = normalizeDialNumber(inputNumber);
    if (!normalizedDialNumber) {
      setLastMessage("Customer phone number is not available.");
      return false;
    }
    if (normalizedDialNumber.length < 8) {
      setLastMessage("Normalized dial number is invalid or too short.");
      return false;
    }

    window.dispatchEvent(
      new CustomEvent("ops:sip-outbound-call", {
        detail: {
          ext: normalizedDialNumber,
          name: displayName,
        },
      }),
    );

    return true;
  };

  const startCall = async (lead: Lead) => {
    if (!lead.phone || dialingLeadId) return;

    setDialingLeadId(lead.id);
    setLastMessage(null);

    try {
      const normalizedDialNumber = normalizeDialNumber(lead.phone);
      if (process.env.NODE_ENV !== "production") {
        console.info("[Agent Cockpit] Lead outbound call", {
          originalNumber: lead.phone,
          normalizedDialNumber,
          extension: agentExtension,
        });
      }

      const sent = requestBrowserSipCall(lead.phone, lead.name);
      if (!sent) return;

      setLastContactedLead(lead);
      setWhatsappMessage((current) => current || `Hello ${lead.name}, this is MegaTrust support regarding ${lead.interest}.`);
      setChatMessages((current) => [
        ...current,
        {
          id: `${lead.id}-${Date.now()}`,
          leadId: lead.id,
          author: "system",
          text: `Browser SIP call requested for ${lead.name}`,
          timestamp: Date.now(),
        },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to bind CRM call event";
      setLastMessage(message);
    } finally {
      setDialingLeadId(null);
    }
  };

  const startManualCall = () => {
    const normalizedDialNumber = normalizeDialNumber(manualCallNumber);
    if (!manualCallNumber.trim()) {
      setLastMessage("Please enter a Saudi mobile number before calling.");
      return;
    }
    if (!normalizedDialNumber || normalizedDialNumber.length < 8) {
      setLastMessage("Normalized dial number is invalid or too short.");
      return;
    }

    const sent = requestBrowserSipCall(manualCallNumber, `Manual ${normalizedDialNumber}`);
    if (sent) {
      setLastContactedLead({
        id: `manual-${Date.now()}`,
        name: `Manual ${normalizedDialNumber}`,
        city: "KSA",
        priority: "Medium",
        phone: normalizedDialNumber,
        interest: "Manual outbound call",
        status: "Calling",
      });
      setManualCallNumber("");
    }
  };

  const saveDisposition = async (disposition: string) => {
    if (!activeCall) return;

    const completedLead = activeCall.lead;
    setIsSavingDisposition(disposition);
    try {
      const response = await fetch(`/api/crm/leads/${encodeURIComponent(completedLead.id)}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...agentHeaders,
        },
        body: JSON.stringify({
          attributes: {
            status: disposition,
            description: [
              callNotes.trim(),
              `Disposition: ${disposition}`,
              `Agent extension: ${agentExtension}`,
              `Duration: ${formatDuration(elapsedSeconds)}`,
            ]
              .filter(Boolean)
              .join("\n"),
          },
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message || `Disposition save failed with ${response.status}`);
      }

      setLastMessage(`Disposition saved: ${disposition}`);
      if (successfulDispositions.has(disposition)) {
        setConnectedCalls((current) => current + 1);
        setLeads((current) => current.filter((lead) => lead.id !== completedLead.id));
      } else {
        setLeads((current) => {
          const existingLead = current.find((lead) => lead.id === completedLead.id) || completedLead;
          const remainingLeads = current.filter((lead) => lead.id !== completedLead.id);

          return [
            ...remainingLeads,
            {
              ...existingLead,
              status: disposition,
              interest: existingLead.description || existingLead.interest,
            },
          ];
        });
      }
      setActiveCall(null);
      setAgentStatus("Wrap-up");
      setCallNotes("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save disposition";
      setLastMessage(message);
    } finally {
      setIsSavingDisposition(null);
    }
  };

  const sendWhatsappMessage = () => {
    if (!focusedChatLead || !whatsappMessage.trim()) return;

    const whatsappNumber = focusedChatLead.phone.replace(/\D/g, "");
    if (!whatsappNumber) {
      setLastMessage("Customer WhatsApp number is not available.");
      return;
    }

    const text = whatsappMessage.trim();
    setChatMessages((current) => [
      ...current,
      {
        id: `${focusedChatLead.id}-${Date.now()}`,
        leadId: focusedChatLead.id,
        author: "agent",
        text,
        timestamp: Date.now(),
      },
    ]);
    setWhatsappMessage("");

    window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  const statusTone =
    agentStatus === "Available"
      ? "border-emerald-300/35 bg-emerald-500/10 text-emerald-100"
      : agentStatus === "Busy"
        ? "border-rose-300/35 bg-rose-500/10 text-rose-100"
        : "border-amber-300/35 bg-amber-500/10 text-amber-100";

  return (
    <div className="space-y-6 text-slate-100">
      <section className="relative overflow-hidden rounded-[2rem] border border-cyan-300/15 bg-slate-950/55 p-5 shadow-[0_0_70px_rgba(0,242,254,0.08)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(0,242,254,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.05)_1px,transparent_1px)] bg-[size:34px_34px] opacity-50" />
        <div className="pointer-events-none absolute -right-24 top-0 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="pointer-events-none absolute left-10 top-20 h-64 w-64 rounded-full bg-emerald-400/10 blur-3xl" />

        <div className="relative flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.22em] text-cyan-100">
              <Radar className="h-3.5 w-3.5" />
              MegaMatrix Agent Console
            </p>
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
              KSA Call Center Cockpit
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300">
              Active SuiteCRM leads, FreePBX click-to-call, and disposition workflow in one low-fatigue operator surface.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 xl:min-w-[620px]">
            <div className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
              <p className="text-xs text-slate-400">Logged Agent</p>
              <div className="mt-2 flex items-center gap-2 text-lg font-bold text-white">
                <UserRound className="h-5 w-5 text-cyan-300" />
                {agentProfile.displayName}
              </div>
            </div>
            <label className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
              <span className="text-xs text-slate-400">Browser SIP Extension</span>
              <input
                value={agentExtension}
                onChange={(event) => setAgentExtension(event.target.value)}
                className="mt-2 w-full rounded-xl border border-cyan-300/20 bg-slate-950/80 px-3 py-2 font-mono text-sm text-cyan-100 outline-none transition focus:border-cyan-300/60"
              />
            </label>
            <div className={`rounded-2xl border p-4 ${statusTone}`}>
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
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          { label: "Calls Made Today", value: callsMadeToday, icon: PhoneCall, tone: "text-emerald-200" },
          { label: "Remaining Leads", value: leads.length, icon: Sparkles, tone: "text-cyan-200" },
          { label: "Connected Calls Ratio", value: `${connectedRatio}%`, icon: Signal, tone: "text-violet-200" },
        ].map((metric) => {
          const Icon = metric.icon;
          return (
            <motion.div
              key={metric.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-3xl border border-white/10 bg-slate-950/55 p-5 shadow-[0_18px_50px_rgba(2,6,23,0.28)] backdrop-blur-xl"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-slate-500">{metric.label}</span>
                <Icon className={`h-5 w-5 ${metric.tone}`} />
              </div>
              <p className="mt-4 text-4xl font-black tracking-tight text-white">{metric.value}</p>
              <span className="mt-3 inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                <CircleDot className="h-3 w-3 fill-emerald-300" />
                Live
              </span>
            </motion.div>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="rounded-[2rem] border border-cyan-300/15 bg-slate-950/45 p-5 backdrop-blur-2xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.24em] text-cyan-300/80">Active KSA Leads</p>
              <h2 className="mt-1 text-2xl font-black text-white">SuiteCRM Dialing Grid</h2>
            </div>
            {isLoadingLeads && (
              <span className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Syncing CRM
              </span>
            )}
          </div>

          <div className="custom-scrollbar grid max-h-[640px] gap-3 overflow-y-auto pr-2">
            {!isLoadingLeads && leads.length === 0 && (
              <div className="rounded-3xl border border-dashed border-cyan-300/20 bg-slate-950/35 p-8 text-center text-sm text-slate-400">
                No SuiteCRM leads assigned to Noura are available right now.
              </div>
            )}
            {leads.map((lead, index) => {
              const isDialing = dialingLeadId === lead.id;
              const isHigh = lead.priority === "High";

              return (
                <motion.div
                  key={lead.id}
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.04 }}
                  className="grid gap-4 rounded-3xl border border-white/10 bg-slate-900/35 p-4 transition hover:border-cyan-300/35 hover:bg-slate-900/55 lg:grid-cols-[1.3fr_1fr_auto]"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-lg font-black text-white">{lead.name}</h3>
                      <span
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                          isHigh
                            ? "border-amber-300/35 bg-amber-500/10 text-amber-100"
                            : "border-cyan-300/35 bg-cyan-500/10 text-cyan-100"
                        }`}
                      >
                        {lead.priority}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">{lead.interest}</p>
                    <p className="mt-2 font-mono text-xs text-cyan-200">Customer number secured in backend</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-sm text-slate-300">
                    <span className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2">
                      <MapPin className="h-4 w-4 text-emerald-300" />
                      {lead.city}
                    </span>
                    <span className="inline-flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2">
                      <BadgeCheck className="h-4 w-4 text-cyan-300" />
                      {lead.status ?? "Active"}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => void startCall(lead)}
                    disabled={!isSipRegistered || Boolean(dialingLeadId)}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/15 px-5 py-3 text-sm font-black text-emerald-50 shadow-[0_0_28px_rgba(16,185,129,0.22)] transition hover:-translate-y-0.5 hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isDialing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
                    {isDialing ? "Dialing..." : "Call"}
                  </button>
                </motion.div>
              );
            })}
          </div>

          <div className="mt-5 overflow-hidden rounded-[1.75rem] border border-cyan-300/15 bg-slate-950/45 shadow-[0_0_55px_rgba(34,211,238,0.08)] backdrop-blur-xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.03] px-5 py-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.24em] text-cyan-300/80">
                  WhatsApp Client Chat
                </p>
                <h3 className="mt-1 text-xl font-black text-white">
                  {focusedChatLead ? focusedChatLead.name : "No customer selected yet"}
                </h3>
                <p className="mt-1 text-xs text-slate-400">
                  {focusedChatLead
                    ? `Linked automatically to the last dialed customer - ${focusedChatLead.city}`
                    : "Press Call on any lead to activate the chat bridge."}
                </p>
              </div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-100">
                <MessageSquareText className="h-3.5 w-3.5" />
                Numbers hidden
              </span>
            </div>

            <div className="min-h-36 space-y-3 px-5 py-4">
              {focusedChatMessages.length ? (
                focusedChatMessages.slice(-5).map((message) => (
                  <div
                    key={message.id}
                    className={`max-w-[84%] rounded-2xl border px-4 py-3 text-sm leading-6 ${
                      message.author === "agent"
                        ? "ms-auto border-emerald-300/25 bg-emerald-500/10 text-emerald-50"
                        : "border-cyan-300/20 bg-cyan-500/10 text-cyan-50"
                    }`}
                  >
                    <p>{message.text}</p>
                    <p className="mt-1 font-mono text-[10px] text-slate-400">
                      {new Date(message.timestamp).toLocaleTimeString("en-GB", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                ))
              ) : (
                <div className="flex min-h-32 items-center justify-center rounded-2xl border border-dashed border-white/10 bg-slate-950/30 text-center text-sm text-slate-400">
                  {focusedChatLead
                    ? "The chat is ready. Type a WhatsApp message below."
                    : "Call a customer first to bind this chat box to their WhatsApp number."}
                </div>
              )}
            </div>

            <div className="grid gap-3 border-t border-white/10 bg-slate-950/30 p-4 md:grid-cols-[1fr_auto]">
              <textarea
                value={whatsappMessage}
                onChange={(event) => setWhatsappMessage(event.target.value)}
                disabled={!focusedChatLead}
                placeholder={
                  focusedChatLead
                    ? `Write WhatsApp message to ${focusedChatLead.name}...`
                    : "Select a lead by pressing Call first..."
                }
                className="min-h-20 resize-none rounded-2xl border border-white/10 bg-slate-950/70 p-4 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-cyan-300/45 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <button
                type="button"
                onClick={sendWhatsappMessage}
                disabled={!focusedChatLead || !whatsappMessage.trim()}
                className="inline-flex min-w-36 items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 text-sm font-black text-emerald-50 shadow-[0_0_26px_rgba(16,185,129,0.18)] transition hover:-translate-y-0.5 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
                Send WhatsApp
              </button>
            </div>
          </div>
        </div>

        <aside className="rounded-[2rem] border border-emerald-300/15 bg-slate-950/55 p-5 shadow-[0_0_70px_rgba(16,185,129,0.08)] backdrop-blur-2xl">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.22em] text-emerald-300/80">Call Control</p>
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
              Call State: {callStatus}
            </p>
            <p className="mt-1 font-mono text-xs text-cyan-200">
              Browser SIP Status: {isSipRegistered ? "Registered" : sipStatus}
            </p>
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-cyan-300/20 bg-cyan-500/10 px-4 py-3">
              <span className="inline-flex items-center gap-2 text-sm text-cyan-100">
                <Clock3 className="h-4 w-4" />
                Duration
              </span>
              <span className="font-mono text-2xl font-black text-white">{formatDuration(elapsedSeconds)}</span>
            </div>
          </div>

          <div className="mt-4 rounded-3xl border border-cyan-300/15 bg-slate-900/45 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
                  Manual Call
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Browser SIP dials via extension {agentExtension || "1010"}.
                </p>
              </div>
              <PhoneCall className="h-5 w-5 text-emerald-300" />
            </div>
            <input
              value={manualCallNumber}
              onChange={(event) => setManualCallNumber(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  startManualCall();
                }
              }}
              placeholder="Enter Saudi number e.g. 0506648093"
              inputMode="tel"
              className="mt-4 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 font-mono text-sm text-cyan-50 outline-none transition placeholder:text-slate-600 focus:border-cyan-300/55"
            />
            <button
              type="button"
              onClick={startManualCall}
              disabled={!isSipRegistered || !manualCallNumber.trim()}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-4 py-3 text-sm font-black text-emerald-50 shadow-[0_0_24px_rgba(16,185,129,0.16)] transition hover:-translate-y-0.5 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <PhoneCall className="h-4 w-4" />
              Call Manual Number
            </button>
            {!isSipRegistered && (
              <p className="mt-2 text-xs text-amber-200">
                SIP is not registered. Please wait before calling.
              </p>
            )}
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
              currentSessionRef.current?.terminate?.();
              currentSessionRef.current = null;
              setActiveCall(null);
              setAgentStatus("Available");
              setCallStatus("Idle");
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
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
    </div>
  );
}

