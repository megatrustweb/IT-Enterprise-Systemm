"use client";

import { useEffect, useMemo, useState } from "react";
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

function mapCrmLead(record: any, index: number): Lead {
  const cityPool = ["Cairo", "Alexandria", "Giza"];
  const phone = record.phoneMobile || record.phoneWork || record.mobile || record.phone || "";
  const description = record.description || record.notes || record.raw?.description || "";
  const status = record.status || "New";
  const name =
    record.name ||
    `${record.firstName ?? ""} ${record.lastName ?? ""}`.trim() ||
    `Lead ${index + 1}`;

  return {
    id: String(record.id || `suitecrm-${index}`),
    name,
    city: record.city || cityPool[index % cityPool.length],
    priority: ["New", "Hot Lead", "Assigned"].includes(status) ? "High" : "Medium",
    phone,
    interest: description || record.accountName || status || "SuiteCRM customer record",
    status,
    description,
  };
}

export default function CallCenterEgyPage() {
  const [agentProfile, setAgentProfile] =
    useState<CallCenterAgentProfile>(defaultAgentProfile);
  const [agentExtension, setAgentExtension] = useState(defaultAgentProfile.extension);
  const [manualDialNumber, setManualDialNumber] = useState("");
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("Available");
  const [leads, setLeads] = useState<Lead[]>([]);
  const [isLoadingLeads, setIsLoadingLeads] = useState(true);
  const [dialingLeadId, setDialingLeadId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [lastContactedLead, setLastContactedLead] = useState<Lead | null>(null);
  const [whatsappMessage, setWhatsappMessage] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callNotes, setCallNotes] = useState("");
  const [lastMessage, setLastMessage] = useState<string | null>(null);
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

    const loadLeads = async () => {
      setIsLoadingLeads(true);
      try {
        const response = await fetch("/api/crm/leads?limit=2000", {
          cache: "no-store",
          headers: agentHeaders,
        });
        if (!response.ok) throw new Error(`CRM request failed with ${response.status}`);

        const payload = await response.json();
        const nextLeads = Array.isArray(payload.leads)
          ? payload.leads.map(mapCrmLead)
          : [];

        if (isMounted) setLeads(nextLeads);
      } catch (error) {
        console.warn("[Call Center EGY] Unable to load SuiteCRM leads.", error);
        if (isMounted) {
          setLeads([]);
          setLastMessage(error instanceof Error ? error.message : "Unable to load CRM leads");
        }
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
    if (!activeCall) {
      setElapsedSeconds(0);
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
        setAgentStatus("Available");
        setDialingLeadId(null);
        setActiveCall((current) => {
          if (current) setLastMessage("Call ended. Agent is available.");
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

  const handleManualDial = () => {
    const cleanedNumber = manualDialNumber.replace(/\D/g, "");
    if (!cleanedNumber) return;

    const routedNumber = `8${cleanedNumber}`;
    dispatchSipCall(routedNumber, `Mobile ${cleanedNumber}`);
    setLastMessage(`Manual call request sent to routed number ${routedNumber}.`);
    setCallsMadeToday((current) => current + 1);
    setActiveCall({
      lead: {
        id: `manual-${Date.now()}`,
        name: `Manual Mobile Call`,
        city: "Egypt",
        priority: "Medium",
        phone: cleanedNumber,
        interest: "Manual outbound call",
        status: "Manual",
      },
      startedAt: Date.now(),
    });
    setAgentStatus("Busy");
    setManualDialNumber("");
  };

  const startCall = async (lead: Lead) => {
    if (!lead.phone || dialingLeadId) return;

    const digits = lead.phone.replace(/\D/g, "");
    if (!digits) return;

    setDialingLeadId(lead.id);
    setLastMessage(null);
    setLastContactedLead(lead);
    setWhatsappMessage(
      (current) =>
        current || `Hello ${lead.name}, this is MegaTrust support regarding ${lead.interest}.`,
    );
    setChatMessages((current) => [
      ...current,
      {
        id: `${lead.id}-${Date.now()}`,
        leadId: lead.id,
        author: "system",
        text: `Call session started with ${lead.name}`,
        timestamp: Date.now(),
      },
    ]);

    try {
      dispatchSipCall(`8${digits}`, lead.name);
      setActiveCall({ lead, startedAt: Date.now() });
      setAgentStatus("Busy");
      setCallsMadeToday((current) => current + 1);
      setLastMessage("Outbound SIP call request sent.");
    } finally {
      setDialingLeadId(null);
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
      setLastMessage(error instanceof Error ? error.message : "Unable to save disposition");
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
    <div className="space-y-6 text-left text-slate-100" dir="ltr">
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgba(34,211,238,0.16),transparent_32%),radial-gradient(circle_at_82%_12%,rgba(168,85,247,0.14),transparent_30%),radial-gradient(circle_at_50%_90%,rgba(16,185,129,0.12),transparent_36%)]" />
        <div className="relative grid gap-6 xl:grid-cols-[1fr_560px] xl:items-center">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
              <Radar className="h-3.5 w-3.5" />
              Egyptian Call Center Console
            </p>
            <h1 className="neon-title text-3xl font-black text-slate-50 sm:text-5xl">
              Call Center EGY
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-200/85">
              SuiteCRM leads, secure outbound calls, dispositions, and WhatsApp follow-up for
              the active Egyptian call-center agent.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-3xl border border-white/10 bg-slate-950/55 p-4 backdrop-blur-xl">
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
            <label className="rounded-3xl border border-emerald-300/25 bg-slate-950/55 p-4 backdrop-blur-xl sm:col-span-2">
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
                  className="min-w-0 flex-1 rounded-xl border border-cyan-300/20 bg-slate-950/80 px-3 py-2 font-mono text-sm text-cyan-100 outline-none transition placeholder:text-slate-600 focus:border-cyan-300/60"
                />
                <button
                  type="button"
                  onClick={handleManualDial}
                  disabled={!manualDialNumber.replace(/\D/g, "")}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 text-sm font-black text-emerald-100 shadow-[0_0_22px_rgba(16,185,129,0.16)] transition hover:-translate-y-0.5 hover:bg-emerald-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                  title="Call with prefix 8"
                >
                  <PhoneCall className="h-4 w-4" />
                  Call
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
            </motion.div>
          );
        })}
      </section>

      <section className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="rounded-[2rem] border border-cyan-300/15 bg-slate-950/45 p-5 backdrop-blur-2xl">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.24em] text-cyan-300/80">
                Active CRM Leads
              </p>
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
                No SuiteCRM leads assigned to this agent are available right now.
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
                  transition={{ delay: index * 0.03 }}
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
                    <p className="mt-2 font-mono text-xs text-cyan-200">
                      Customer number secured in backend
                    </p>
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
                    disabled={!lead.phone || Boolean(dialingLeadId)}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-300/40 bg-emerald-500/15 px-5 py-3 text-sm font-black text-emerald-50 shadow-[0_0_28px_rgba(16,185,129,0.22)] transition hover:-translate-y-0.5 hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {isDialing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PhoneCall className="h-4 w-4" />}
                    {isDialing ? "Dialing..." : lead.phone ? "Call" : "No phone"}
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
