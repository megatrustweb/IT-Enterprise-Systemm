"use client";

import { useEffect, useRef, useState } from "react";
import { Headphones, Loader2, PhoneCall, PhoneOff, RefreshCw, Save } from "lucide-react";

type CallerInfo = {
  name: string;
  ext: string;
};

type SipModule = typeof import("sip.js");

type SipInvitation = {
  remoteIdentity?: {
    displayName?: string;
    uri?: {
      user?: string;
      toString?: () => string;
    };
  };
  accept: (options?: unknown) => Promise<void>;
  reject: () => Promise<void>;
  stateChange?: {
    addListener: (listener: (state: string) => void) => void;
  };
  sessionDescriptionHandler?: {
    peerConnection?: RTCPeerConnection;
  };
};

const defaultConfig = {
  websocketServer: "wss://10.10.2.11:8089/ws",
  domain: "10.10.2.11",
  ringGroup: "3333",
  password: "WebRTC@Password2026",
  displayName: "IT Agent",
};

function getStoredExtension() {
  if (typeof window === "undefined") return "102";
  return window.localStorage.getItem("it_webrtc_inbound_extension") || "102";
}

function extractCaller(invitation: SipInvitation): CallerInfo {
  const name =
    invitation.remoteIdentity?.displayName ||
    invitation.remoteIdentity?.uri?.user ||
    "Unknown Caller";
  const ext =
    invitation.remoteIdentity?.uri?.user ||
    invitation.remoteIdentity?.uri?.toString?.() ||
    "Unknown";

  return { name, ext };
}

function attachRemoteAudio(invitation: SipInvitation, audioElement: HTMLAudioElement | null) {
  const peerConnection = invitation.sessionDescriptionHandler?.peerConnection;
  if (!peerConnection || !audioElement) return;

  const remoteStream = new MediaStream();
  peerConnection.getReceivers().forEach((receiver) => {
    if (receiver.track?.kind === "audio") {
      remoteStream.addTrack(receiver.track);
    }
  });

  audioElement.srcObject = remoteStream;
  void audioElement.play().catch(() => undefined);
}

export function InboundCallReceiver() {
  const [incomingCall, setIncomingCall] = useState<SipInvitation | null>(null);
  const [callStatus, setCallStatus] = useState("Disconnected");
  const [callerInfo, setCallerInfo] = useState<CallerInfo>({ name: "", ext: "" });
  const [extension, setExtension] = useState(getStoredExtension);
  const [isRegistering, setIsRegistering] = useState(false);

  const sipModuleRef = useRef<SipModule | null>(null);
  const userAgentRef = useRef<unknown>(null);
  const registererRef = useRef<unknown>(null);
  const incomingCallRef = useRef<SipInvitation | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const cleanupSip = async () => {
    try {
      const registerer = registererRef.current as
        | { unregister?: () => Promise<void> }
        | null;
      await registerer?.unregister?.();
    } catch (error) {
      console.warn("[InboundCallReceiver] unregister failed", error);
    }

    try {
      const userAgent = userAgentRef.current as { stop?: () => Promise<void> } | null;
      await userAgent?.stop?.();
    } catch (error) {
      console.warn("[InboundCallReceiver] stop failed", error);
    }

    userAgentRef.current = null;
    registererRef.current = null;
  };

  const registerAgent = async (nextExtension = extension) => {
    setIsRegistering(true);
    setCallStatus("Connecting to FreePBX WebSocket...");

    try {
      await cleanupSip();
      const SIP = sipModuleRef.current ?? (await import("sip.js"));
      sipModuleRef.current = SIP;

      const uri = SIP.UserAgent.makeURI(
        `sip:${nextExtension}@${defaultConfig.domain}`,
      );

      if (!uri) {
        throw new Error("Unable to build SIP URI.");
      }

      const userAgent = new SIP.UserAgent({
        uri,
        transportOptions: {
          server: defaultConfig.websocketServer,
        },
        authorizationUsername: nextExtension,
        authorizationPassword: defaultConfig.password,
        displayName: defaultConfig.displayName,
        delegate: {
          onInvite: (invitation) => {
            const sipInvitation = invitation as unknown as SipInvitation;
            incomingCallRef.current = sipInvitation;
            setIncomingCall(sipInvitation);
            setCallerInfo(extractCaller(sipInvitation));
            setCallStatus(`Incoming call from Ring Group ${defaultConfig.ringGroup}`);

            sipInvitation.stateChange?.addListener((state) => {
              if (state === SIP.SessionState.Established) {
                attachRemoteAudio(sipInvitation, remoteAudioRef.current);
                setCallStatus("In Call (Active)");
              }

              if (
                state === SIP.SessionState.Terminated ||
                state === SIP.SessionState.Terminating
              ) {
                setIncomingCall(null);
                incomingCallRef.current = null;
                setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
                if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
              }
            });
          },
        },
        sessionDescriptionHandlerFactoryOptions: {
          peerConnectionConfiguration: {
            iceServers: [{ urls: ["stun:stun.l.google.com:19302"] }],
          },
        },
      });

      const registerer = new SIP.Registerer(userAgent);
      userAgentRef.current = userAgent;
      registererRef.current = registerer;

      await userAgent.start();
      await registerer.register();

      window.localStorage.setItem("it_webrtc_inbound_extension", nextExtension);
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown SIP error";
      console.error("[InboundCallReceiver] registration failed", error);
      setCallStatus(`Registration failed: ${message}`);
    } finally {
      setIsRegistering(false);
    }
  };

  useEffect(() => {
    void registerAgent(extension);

    return () => {
      void cleanupSip();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveExtension = () => {
    const cleaned = extension.replace(/[^\d]/g, "");
    setExtension(cleaned || "102");
    void registerAgent(cleaned || "102");
  };

  const handleAnswer = async () => {
    if (!incomingCallRef.current) return;

    try {
      setCallStatus("Requesting microphone access...");
      await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      await incomingCallRef.current.accept({
        sessionDescriptionHandlerOptions: {
          constraints: { audio: true, video: false },
        },
      });
      setCallStatus("In Call (Active)");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Microphone access failed";
      console.error("[InboundCallReceiver] answer failed", error);
      setCallStatus(`Answer failed: ${message}`);
    }
  };

  const handleReject = async () => {
    if (!incomingCallRef.current) return;

    try {
      await incomingCallRef.current.reject();
    } catch (error) {
      console.warn("[InboundCallReceiver] reject failed", error);
    } finally {
      incomingCallRef.current = null;
      setIncomingCall(null);
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
    }
  };

  const isRegistered = callStatus.includes("Registered");

  return (
    <div className="mt-4 rounded-3xl border border-emerald-300/25 bg-slate-950/55 p-4 backdrop-blur-xl">
      <audio ref={remoteAudioRef} autoPlay className="hidden" />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-2xl border border-emerald-300/35 bg-emerald-500/10 p-3 text-emerald-100">
            <Headphones className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-white">Inbound WebRTC Receiver</p>
            <p className="mt-1 text-xs text-slate-400">
              Ring Group {defaultConfig.ringGroup} listens through extension{" "}
              <span className="font-mono text-emerald-300">{extension}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-slate-900/65 px-3 py-2 text-xs">
            <span
              className={`h-2 w-2 rounded-full ${
                isRegistered
                  ? "bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.85)]"
                  : "bg-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.75)]"
              }`}
            />
            <span className="text-slate-300">
              Line status:{" "}
              <span className="font-mono text-emerald-300">{callStatus}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              value={extension}
              onChange={(event) => setExtension(event.target.value)}
              className="w-24 rounded-xl border border-cyan-300/20 bg-slate-950/70 px-3 py-2 font-mono text-sm text-slate-100 outline-none focus:border-cyan-300/60"
              placeholder="102"
            />
            <button
              type="button"
              onClick={handleSaveExtension}
              disabled={isRegistering}
              className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 p-2 text-cyan-100 transition hover:bg-cyan-500/20 disabled:opacity-50"
              title="Save and register extension"
            >
              {isRegistering ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => void registerAgent(extension)}
              disabled={isRegistering}
              className="rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-2 text-emerald-100 transition hover:bg-emerald-500/20 disabled:opacity-50"
              title="Reconnect"
            >
              <RefreshCw className={`h-4 w-4 ${isRegistering ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {incomingCall && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xl">
          <div className="w-full max-w-md rounded-3xl border-2 border-emerald-400 bg-slate-950/95 p-6 text-center text-slate-100 shadow-[0_0_80px_rgba(16,185,129,0.35)]">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-emerald-300/45 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.28)]">
              <PhoneCall className="h-8 w-8 animate-pulse" />
            </div>
            <h3 className="text-xl font-black text-white">
              مكالمة واردة للدعم الفني ({defaultConfig.ringGroup})
            </h3>
            <p className="mt-3 font-mono text-lg font-bold text-emerald-300">
              {callerInfo.name}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              الداخلي المتصل:{" "}
              <span className="font-mono text-white">{callerInfo.ext}</span>
            </p>
            <div className="mt-6 flex justify-center gap-4 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => void handleAnswer()}
                className="flex-1 rounded-2xl bg-emerald-600 px-4 py-3 font-bold text-white transition hover:bg-emerald-500"
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <PhoneCall className="h-5 w-5" />
                  رد 🟢
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleReject()}
                className="flex-1 rounded-2xl bg-rose-600 px-4 py-3 font-bold text-white transition hover:bg-rose-500"
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <PhoneOff className="h-5 w-5" />
                  رفض 🔴
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
