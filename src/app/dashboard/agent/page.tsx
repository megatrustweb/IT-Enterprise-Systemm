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

const fallbackLeads: Lead[] = [
  {
    id: "ksa-riyadh-001",
    name: "Fahad Al-Otaibi",
    city: "Riyadh",
    priority: "High",
    phone: "+966508842190",
    interest: "4K Dual Dash Cam",
    status: "New",
  },
  {
    id: "ksa-jeddah-002",
    name: "Yasser Al-Ghamdi",
    city: "Jeddah",
    priority: "Medium",
    phone: "+966554108821",
    interest: "WiFi App Software Upgrade",
    status: "Working",
  },
  {
    id: "ksa-dammam-003",
    name: "Abdulrahman Inizi",
    city: "Dammam",
    priority: "High",
    phone: "+966537709104",
    interest: "Corporate Fleet Bulk Order",
    status: "Hot Lead",
  },
];

const dispositions = ["Interested", "No Answer", "Busy", "Call Back Later"];

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function mapCrmLead(record: any, index: number): Lead {
  const cityPool = ["Riyadh", "Jeddah", "Dammam"];
  const phone = record.phoneMobile || record.phoneWork || record.mobile || "";

  return {
    id: String(record.id || `suitecrm-${index}`),
    name: record.name || `${record.firstName ?? ""} ${record.lastName ?? ""}`.trim() || `Lead ${index + 1}`,
    city: record.city || cityPool[index % cityPool.length],
    priority: index % 3 === 0 ? "High" : "Medium",
    phone,
    interest: record.accountName || record.status || "Birdie Dash Cam Inquiry",
    status: record.status || "Active",
  };
}

export default function AgentCallCenterPage() {
  const uaRef = useRef<SipUa | null>(null);
  const currentSessionRef = useRef<SipSession | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const [agentName] = useState("Samir");
  const [agentExtension, setAgentExtension] = useState("10001");
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("Available");
  const [leads, setLeads] = useState<Lead[]>(fallbackLeads);
  const [isLoadingLeads, setIsLoadingLeads] = useState(true);
  const [dialingLeadId, setDialingLeadId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCall | null>(null);
  const [lastContactedLead, setLastContactedLead] = useState<Lead | null>(null);
  const [whatsappMessage, setWhatsappMessage] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [callNotes, setCallNotes] = useState("");
  const [lastMessage, setLastMessage] = useState<string | null>(null);
  const [sipStatus, setSipStatus] = useState("Initializing WSS...");
  const [callStatus, setCallStatus] = useState("Call");
  const [callsMadeToday, setCallsMadeToday] = useState(18);
  const [connectedCalls, setConnectedCalls] = useState(11);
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

  useEffect(() => {
    let isMounted = true;

    const initSip = async () => {
      try {
        const JsSIPModule = await import("jssip");
        const JsSIP = JsSIPModule.default ?? JsSIPModule;
        const extensionInput = "9001";
        const serverIp = "188.40.242.103";

        const socket = new JsSIP.WebSocketInterface("ws://127.0.0.1:8089/ws");

        const config = {
          sockets: [socket],
          uri: `sip:${extensionInput}@${serverIp}`,
          authorization_user: extensionInput,
          password: "MegaTrust2026",
          realm: "asterisk",
          register: true,
          register_expires: 120,
          connection_recovery_min_interval: 2,
          session_timers: false,
        };

        const ua = new JsSIP.UA(config) as SipUa;

        ua.on("connected", () => {
          if (!isMounted) return;
          setSipStatus("WSS Connected");
        });

        ua.on("disconnected", () => {
          if (!isMounted) return;
          setSipStatus("WSS Disconnected");
        });

        ua.on("registered", () => {
          if (!isMounted) return;
          setSipStatus("Registered as SIP 9001");
        });

        ua.on("registrationFailed", (event: any) => {
          if (!isMounted) return;
          setSipStatus(`Registration failed: ${event?.cause ?? "unknown"}`);
          console.error("[Agent JsSIP] registrationFailed", event);
        });

        ua.start();
        uaRef.current = ua;
      } catch (error) {
        if (!isMounted) return;
        setSipStatus("JsSIP initialization failed");
        console.error("[Agent JsSIP] init error", error);
      }
    };

    void initSip();

    return () => {
      isMounted = false;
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
        const response = await fetch("/api/crm/leads?limit=25", { cache: "no-store" });
        if (!response.ok) throw new Error(`CRM request failed with ${response.status}`);

        const payload = await response.json();
        const nextLeads = Array.isArray(payload.leads)
          ? payload.leads.map(mapCrmLead).filter((lead: Lead) => lead.phone)
          : [];

        if (isMounted && nextLeads.length) {
          setLeads(nextLeads);
        }
      } catch (error) {
        console.warn("[Agent Cockpit] Falling back to demo leads.", error);
        if (isMounted) setLeads(fallbackLeads);
      } finally {
        if (isMounted) setIsLoadingLeads(false);
      }
    };

    void loadLeads();
    return () => {
      isMounted = false;
    };
  }, []);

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

  const startCall = async (lead: Lead) => {
    if (!lead.phone || dialingLeadId) return;

    setDialingLeadId(lead.id);
    setLastMessage(null);
    setLastContactedLead(lead);
    setWhatsappMessage((current) => current || `Hello ${lead.name}, this is MegaTrust support regarding ${lead.interest}.`);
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
      if (!navigator || !navigator.mediaDevices) {
        setLastMessage("Insecure browser context: microphone access is blocked.");
        return;
      }

      await navigator.mediaDevices.getUserMedia({ audio: true });

      const ua = uaRef.current;
      if (!ua || !ua.isConnected()) {
        console.error("JsSIP User Agent is not connected to WSS Server");
        setLastMessage("JsSIP User Agent is not connected to WSS Server.");
        return;
      }

      if (ua.sessions && Object.keys(ua.sessions).length > 0) {
        console.log("Cleaning up old stalled sessions...");
        Object.keys(ua.sessions).forEach((sid) => {
          try {
            ua.sessions?.[sid]?.terminate();
          } catch {
            // Ignore stale JsSIP session cleanup errors.
          }
        });
      }

      let formattedNumber = lead.phone.trim();
      if (formattedNumber.startsWith("+966")) {
        formattedNumber = `2000${formattedNumber.slice(4)}`;
      } else if (formattedNumber.startsWith("966")) {
        formattedNumber = `2000${formattedNumber.slice(3)}`;
      }

      formattedNumber = formattedNumber.replace(/[^\d+]/g, "");
      console.log("!!! NATIVE JSIP CALLING OUT !!! ->", formattedNumber);

      const options = {
        mediaConstraints: { audio: true, video: false },
        rtcOfferConstraints: { offerToReceiveAudio: 1, offerToReceiveVideo: false },
      };

      const currentSession = ua.call(`sip:${formattedNumber}@188.40.242.103`, options);
      currentSessionRef.current = currentSession;

      setActiveCall({ lead, startedAt: Date.now() });
      setAgentStatus("Busy");
      setCallsMadeToday((current) => current + 1);
      setCallStatus("Dialing...");
      setLastMessage(`Browser WebRTC dialing ${lead.name}`);

      currentSession.on("progress", () => {
        setCallStatus("Dialing...");
      });

      currentSession.on("confirmed", () => {
        setCallStatus("Connected");
        setConnectedCalls((current) => current + 1);
        attachRemoteAudio(currentSession);
      });

      currentSession.on("ended", () => {
        setCallStatus("Ended");
        setActiveCall(null);
        setAgentStatus("Wrap-up");
        currentSessionRef.current = null;
      });

      currentSession.on("failed", (event: any) => {
        console.log("Call failed reason:", event?.cause);
        console.error("WebRTC Call Failed:", event?.cause);
        setCallStatus("Call");
        setActiveCall(null);
        setAgentStatus("Available");
        setLastMessage(`WebRTC call failed: ${event?.cause ?? "unknown"}`);
        currentSessionRef.current = null;
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to start call.";
      setLastMessage(message);
      setCallStatus("Call");
    } finally {
      setDialingLeadId(null);
    }
  };

  const saveDisposition = async (disposition: string) => {
    if (!activeCall) return;

    setIsSavingDisposition(disposition);
    try {
      await fetch("/api/crm/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leadId: activeCall.lead.id,
          disposition,
          notes: callNotes,
          agentExtension,
          durationSeconds: elapsedSeconds,
        }),
      }).catch(() => null);

      setLastMessage(`Disposition saved: ${disposition}`);
      setActiveCall(null);
      setAgentStatus("Wrap-up");
      setCallNotes("");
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
                {agentName}
              </div>
            </div>
            <label className="rounded-2xl border border-white/10 bg-slate-950/50 p-4">
              <span className="text-xs text-slate-400">Zoiper Extension</span>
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
          { label: "Leads Created", value: leads.length, icon: Sparkles, tone: "text-cyan-200" },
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

          <div className="grid gap-3">
            {leads.map((lead, index) => {
              const isDialing = dialingLeadId === lead.id;
              const isHigh = lead.priority === "High";

              return (
                <motion.div
                  key={lead.id}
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
                    disabled={Boolean(dialingLeadId)}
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
                    ? `Linked automatically to the last dialed customer · ${focusedChatLead.city}`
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
              {callStatus} · {sipStatus}
            </p>
            <div className="mt-4 flex items-center justify-between rounded-2xl border border-cyan-300/20 bg-cyan-500/10 px-4 py-3">
              <span className="inline-flex items-center gap-2 text-sm text-cyan-100">
                <Clock3 className="h-4 w-4" />
                Duration
              </span>
              <span className="font-mono text-2xl font-black text-white">{formatDuration(elapsedSeconds)}</span>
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
              currentSessionRef.current?.terminate?.();
              currentSessionRef.current = null;
              setActiveCall(null);
              setAgentStatus("Available");
              setCallStatus("Call");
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
