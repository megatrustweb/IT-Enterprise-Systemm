"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Headphones, Loader2, Mic, MicOff, PhoneCall, PhoneForwarded, PhoneOff, RefreshCw, Save, Volume1, Volume2, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";
import {
  getCallCenterBrandFromPathname,
  getCallCenterBrandFromUsername,
  scopedCallCenterStorageKey,
} from "@/lib/call-center-workspaces";

type CallerInfo = {
  name: string;
  ext: string;
};

type CallState = "idle" | "ringing" | "active";
type CallDirection = "inbound" | "outbound";

type OutboundCallDetail = {
  ext: string;
  name: string;
};

type OutboundCallState = "Calling" | "Ringing" | "Connected" | "Ended" | "Failed";

type MediaDiagnostics = {
  microphonePermissionGranted: boolean;
  localAudioTrackAttached: boolean;
  localRtpSending: boolean;
  remoteAudioTrackReceived: boolean;
  remoteAudioPlaying: boolean;
};

type SipModule = typeof import("sip.js");

type SipUserAgentInstance = {
  isConnected?: () => boolean;
};

type SipInvitation = {
  state?: unknown;
  remoteIdentity?: {
    displayName?: string;
    uri?: {
      user?: string;
      toString?: () => string;
    };
  };
  accept: (options?: unknown) => Promise<void>;
  reject: () => Promise<void>;
  bye?: () => Promise<void> | void;
  cancel?: () => Promise<void> | void;
  terminate?: () => Promise<void> | void;
  dispose?: () => Promise<void> | void;
  destroy?: () => Promise<void> | void;
  stateChange?: {
    addListener: (listener: (state: string) => void) => void;
  };
  delegate?: {
    onBye?: (request?: { accept?: () => Promise<void> }) => void;
  };
  sessionDescriptionHandler?: {
    peerConnection?: RTCPeerConnection;
  };
};

const defaultConfig = {
  // Signaling over the Cloudflare Tunnel (trusted cert → works on mobile/anywhere).
  // Audio (RTP) still flows to the PBX over the VPN.
  websocketServers: ["wss://wss.megatrust.live/ws"],
  domain: "10.10.2.11",
  ringGroup: "3333",
  password: "WebRTC@Password2026",
  displayName: "IT Agent",
};

const sessionMediaOptions = {
  constraints: { audio: true, video: false },
  iceGatheringTimeout: 500,
};

// m_5000 (Birdie/KSA) SIP extension on the shared local PBX (10.10.2.11).
const M5000_EXTENSION = "60";

const SIP_EXTENSION_BY_USERNAME: Record<string, string> = {
  m_2030: "4444",
  m_2031: "102",
  m_3002: "6666",
  m_5000: M5000_EXTENSION,
  m_4058: "20",
  m_748: "90",
  m_4065: "95", // رحمة — her own ext, converted to plain SIP (media_encryption=no) for the native softphone
  m_518: "518",
  m_4085: "10",
  m_281: "50",
  m_4010: "10004", // Karim — Birdie Technical Support (WebRTC)
  m_3001: "10012", // Islam Ramadan — Support Manager (WebRTC)
  // Birdie KSA call-center agents (from all-call-center-birdi roster).
  m_1031: "30", // انجي عادل
  m_1188: "40", // احمد علاء
  m_1026: "70", // سماح عبد النعيم
  m_4091: "80", // مازن عبد الفتاح
  m_2040: "100", // روان شوقي
  // هدير محمود — her real PBX extension, the one her Zoiper registers on. 110 was
  // provisioned for the old web client and her calls fail on it.
  m_1170: "100104",
};

/** The call-center SIP extension mapped to a username, or null if the user has none. */
export function sipExtensionForUsername(username: string | null | undefined): string | null {
  const u = String(username || "").toLowerCase().trim();
  return (u && SIP_EXTENSION_BY_USERNAME[u]) || null;
}

const SIP_SECRET_BY_EXTENSION: Record<string, string> = {
  "102": process.env.NEXT_PUBLIC_SIP_SECRET_102 || process.env.NEXT_PUBLIC_SIP_SECRET || "WebRTC@Password2026",
  "4444": process.env.NEXT_PUBLIC_SIP_SECRET_4444 || "1234567890",
  "6666": process.env.NEXT_PUBLIC_SIP_SECRET_6666 || "1234567890",
  "10004": process.env.NEXT_PUBLIC_SIP_SECRET_10004 || "1234567890",
  "10012": process.env.NEXT_PUBLIC_SIP_SECRET_10012 || "1234567890",
  "10009": process.env.NEXT_PUBLIC_SIP_SECRET_10009 || "Ea5608300Ea@",
  "10010": process.env.NEXT_PUBLIC_SIP_SECRET_10010 || "Ea5608300Ea@",
  "518": process.env.NEXT_PUBLIC_SIP_SECRET_518 || "1234567890",
  "10": process.env.NEXT_PUBLIC_SIP_SECRET_10 || "1234567890",
  "20": process.env.NEXT_PUBLIC_SIP_SECRET_20 || "1234567890",
  "50": process.env.NEXT_PUBLIC_SIP_SECRET_50 || "1234567890",
  "60": process.env.NEXT_PUBLIC_SIP_SECRET_60 || "1234567890",
  "90": process.env.NEXT_PUBLIC_SIP_SECRET_90 || "1234567890",
  "95": process.env.NEXT_PUBLIC_SIP_SECRET_95 || "1234567890",
  "101010": process.env.NEXT_PUBLIC_SIP_SECRET_101010 || "1234567890", // رحمة (Zoiper ext)
  "100104": process.env.NEXT_PUBLIC_SIP_SECRET_100104 || "1234567890", // هدير (Zoiper ext)
  // Birdie KSA call-center agents (ext 70/100/110 newly provisioned with the
  // standard secret; 30/40/80 pre-existing on the PBX with the same standard).
  "30": process.env.NEXT_PUBLIC_SIP_SECRET_30 || "1234567890",
  "40": process.env.NEXT_PUBLIC_SIP_SECRET_40 || "1234567890",
  "70": process.env.NEXT_PUBLIC_SIP_SECRET_70 || "1234567890",
  "80": process.env.NEXT_PUBLIC_SIP_SECRET_80 || "1234567890",
  "100": process.env.NEXT_PUBLIC_SIP_SECRET_100 || "1234567890",
  "110": process.env.NEXT_PUBLIC_SIP_SECRET_110 || "1234567890",
  // Birdie Tech-Support agent (Atef m_242), provisioned from the system.
  "170": process.env.NEXT_PUBLIC_SIP_SECRET_170 || "1234567890",
};

function getMappedExtensionFromUsername() {
  if (typeof window === "undefined") return "";
  const username = window.localStorage.getItem("ops_matrix_username")?.toLowerCase().trim();
  return username ? SIP_EXTENSION_BY_USERNAME[username] || "" : "";
}

function getCurrentUsername() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem("ops_matrix_username")?.toLowerCase().trim() || "";
}

/**
 * Accounts that have no phone at all (Asmaa Ahmed's archive-only account, 2026-11-24): the
 * receiver never registers for them. Without this, an account with no extension of its own
 * falls back to the shared "102" and its browser would knock that extension's real device
 * off the PBX.
 */
const NO_PHONE_USERNAMES: ReadonlySet<string> = new Set(["asmaa.ahmed"]);

function getCurrentCallCenterBrand() {
  if (typeof window === "undefined") return null;
  return (
    getCallCenterBrandFromPathname(window.location.pathname) ||
    getCallCenterBrandFromUsername(getCurrentUsername())
  );
}

function shouldUseBirdieWorkspace() {
  return getCurrentCallCenterBrand() === "birdie" || getCurrentUsername() === "m_5000";
}

function getSipConnectionConfig() {
  // m_5000 (Birdie/KSA) now uses the SAME local-PBX connection as m_4058:
  // signaling over wss.megatrust.live (Cloudflare Tunnel), audio over VPN to 10.10.2.11.
  // The old remote-PBX config (m5000Config / 5.9.246.221) is retired.
  return defaultConfig;
}

function getStoredExtension() {
  if (typeof window === "undefined") return "102";
  const brand = getCurrentCallCenterBrand();
  return (
    getMappedExtensionFromUsername() ||
    (brand
      ? window.localStorage.getItem(scopedCallCenterStorageKey(brand, "ops_matrix_sip_extension"))
      : "") ||
    (brand
      ? window.localStorage.getItem(scopedCallCenterStorageKey(brand, "it_webrtc_inbound_extension"))
      : "") ||
    window.localStorage.getItem("ops_matrix_sip_extension") ||
    window.localStorage.getItem("it_webrtc_inbound_extension") ||
    "102"
  );
}

function getAuthorizationPassword(extension: string) {
  // Any extension not explicitly mapped is one PROVISIONED FROM THE SYSTEM, which
  // always gets the standard secret (PBX_EXT_SECRET = "1234567890"). Falling back to
  // that — instead of the 102 default — makes every newly-created extension register
  // without editing this map. Mapped extensions are unchanged.
  return SIP_SECRET_BY_EXTENSION[extension] || "1234567890";
}

function normalizeDialNumberForEgypt(input: string): string {
  const digits = String(input || "").replace(/\D/g, "");
  if (!digits) return "";
  // A number already prefixed for a gateway route ("00…", e.g. the KSA support
  // gateway 005XXXXXXXX) is final — never re-map its leading 0 to a "2".
  if (digits.startsWith("00")) return digits;
  if (digits.startsWith("2")) return digits;
  if (digits.startsWith("0")) return `2${digits.slice(1)}`;
  return digits;
}

function normalizeDialNumberForBirdie(input: string): string {
  // Birdie/KSA (m_5000) dials the number exactly as entered — NO outbound
  // route prefix (previously "200"). Send the digits as-is.
  return String(input || "").replace(/\D/g, "");
}

function shouldUseBirdieDialNormalization() {
  return shouldUseBirdieWorkspace();
}

function emitBrowserSipStatus(status: string, extension: string) {
  window.dispatchEvent(
    new CustomEvent("ops:sip-registration-status", {
      detail: {
        status,
        extension,
        registered: status.includes("Registered"),
      },
    }),
  );
}

/** Human message (Arabic) for a SIP rejection status code on an outbound call. */
function sipRejectMessage(code: number): string {
  switch (code) {
    case 486:
    case 600:
      return "📵 الرقم مشغول";
    case 480:
      return "📴 الرقم مغلق أو غير متاح";
    case 404:
    case 604:
      return "❌ رقم غير موجود";
    case 484:
    case 485:
      return "⚠️ رقم غير صحيح";
    case 403:
      return "🚫 المكالمة مرفوضة من الشبكة";
    case 603:
      return "🚫 تم رفض المكالمة";
    case 408:
    case 487:
      return "⏳ لا يوجد رد";
    case 503:
      return "⚠️ الخدمة غير متاحة حالياً";
    default:
      return code ? `تعذّر الاتصال (${code})` : "تعذّر الاتصال";
  }
}

function emitOutboundCallState(detail: {
  state: OutboundCallState;
  name: string;
  ext: string;
  message?: string;
}) {
  window.dispatchEvent(
    new CustomEvent("ops:sip-outbound-call-state", {
      detail,
    }),
  );
}

function validateM5000SipConfig(extension: string, connectionConfig: typeof defaultConfig) {
  // m_5000 now shares m_4058's local-PBX config; no Birdie-specific enforcement.
  // The generic secret check in registerAgent covers a missing password.
  void extension;
  void connectionConfig;
  return null;
}

function emitInboundCallEvent(detail: {
  phase: "ringing" | "active" | "ended" | "rejected";
  callerName: string;
  callerExt: string;
}) {
  window.dispatchEvent(
    new CustomEvent("ops:sip-inbound-call", {
      detail,
    }),
  );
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

function formatCallDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function normalizeSessionState(state: unknown) {
  return String(state || "").toLowerCase();
}

const emptyMediaDiagnostics: MediaDiagnostics = {
  microphonePermissionGranted: false,
  localAudioTrackAttached: false,
  localRtpSending: false,
  remoteAudioTrackReceived: false,
  remoteAudioPlaying: false,
};

let sipCleanupBarrier: Promise<void> = Promise.resolve();
let sharedUserAgent: unknown = null;
let sharedRegisterer: unknown = null;
let sharedRegisteredExtension: string | null = null;
let activeUiHandlers:
  | {
      handleInvite: (invitation: SipInvitation, SIP: SipModule) => void;
    }
  | null = null;

// Native softphone bridge exposed by the Mega System desktop app (Electron +
// bundled PJSIP). When present, calling routes through native SIP/RTP (Zoiper-grade
// audio) instead of browser WebRTC — the whole SIP.js path below is skipped. Browser
// agents never have this object, so their behavior is completely unchanged.
type NativePhoneEvent =
  | { type: "reg"; status: "registering" | "registered" | "failed" | "unregistered"; extension?: string }
  | { type: "incoming"; number: string; name: string }
  | { type: "callstate"; state: "dialing" | "ringing" | "active" | "ended"; number?: string };

type NativePhoneApi = {
  available: () => Promise<boolean>;
  status: () => Promise<{ reg: string; ext: string | null; inCall: boolean }>;
  register: (ext: string, password: string, domain: string) => Promise<void>;
  dial: (number: string, domain?: string) => Promise<void>;
  answer: () => Promise<void>;
  hangup: () => Promise<void>;
  mute: (on: boolean) => Promise<void>;
  stop: () => Promise<void>;
  onEvent: (cb: (e: NativePhoneEvent) => void) => () => void;
};

function getNativePhone(): NativePhoneApi | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { megaDesktop?: { phone?: NativePhoneApi } }).megaDesktop?.phone;
}

type InboundCallReceiverProps = {
  showPanel?: boolean;
  incomingEnabled?: boolean;
  suppressCallModal?: boolean;
  inboundModalVariant?: "dark" | "light";
};

export function InboundCallReceiver({
  showPanel = true,
  incomingEnabled = true,
  suppressCallModal = false,
  inboundModalVariant = "dark",
}: InboundCallReceiverProps) {
  const { language } = useLanguage();
  const [incomingCall, setIncomingCall] = useState<SipInvitation | null>(null);
  const [callStatus, setCallStatus] = useState("Disconnected");
  const [callerInfo, setCallerInfo] = useState<CallerInfo>({ name: "", ext: "" });
  const [extension, setExtension] = useState(getStoredExtension);
  const [isRegistering, setIsRegistering] = useState(false);
  const [hasActiveSession, setHasActiveSession] = useState(false);
  const [isMounted, setIsMounted] = useState(false);
  const [callState, setCallState] = useState<CallState>("idle");
  const [callDirection, setCallDirection] = useState<CallDirection>("inbound");
  const [callDuration, setCallDuration] = useState(0);
  const [mediaDiagnostics, setMediaDiagnostics] =
    useState<MediaDiagnostics>(emptyMediaDiagnostics);
  // Call connected (via tunnel) but no audio arriving = agent is off-VPN.
  const [noAudioWarning, setNoAudioWarning] = useState(false);
  const [showEnableAudioButton, setShowEnableAudioButton] = useState(false);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);
  const [isConnectingCall, setIsConnectingCall] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const [speakerSupported, setSpeakerSupported] = useState(false);
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  // Hand the LIVE call over to Technical Support (blind-transfer to ring group 9999).
  const [transferringCall, setTransferringCall] = useState(false);
  const [transferMsg, setTransferMsg] = useState("");
  const loudspeakerCtxRef = useRef<{ ctx: AudioContext; src: MediaStreamAudioSourceNode } | null>(null);

  const sipModuleRef = useRef<SipModule | null>(null);
  const userAgentRef = useRef<unknown>(null);
  const registererRef = useRef<unknown>(null);
  const incomingCallRef = useRef<SipInvitation | null>(null);
  const currentSessionRef = useRef<SipInvitation | null>(null);
  // Native-softphone call bookkeeping (no SIP.js session object exists in that mode).
  const nativeCallActiveRef = useRef(false);
  const nativeCallerRef = useRef<CallerInfo>({ name: "", ext: "" });
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const mediaBindIntervalRef = useRef<number | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callTimerRef = useRef<number | null>(null);
  const outboundDialTimeoutRef = useRef<number | null>(null);
  const rtpStatsIntervalRef = useRef<number | null>(null);
  const callStateRef = useRef<CallState>("idle");
  const callDirectionRef = useRef<CallDirection>("inbound");
  const handleHangupRef = useRef<() => Promise<void>>(async () => {});
  const bindSessionMediaRef = useRef<(session: SipInvitation) => Promise<void>>(async () => {});
  const playRemoteAudioRef = useRef<(session: SipInvitation) => Promise<boolean>>(async () => false);
  const endInboundCallRef = useRef<
    (session: SipInvitation, options?: { phase?: "ended" | "rejected" }) => void
  >(() => {});
  const ringtoneContextRef = useRef<AudioContext | null>(null);
  const ringtoneGainRef = useRef<GainNode | null>(null);
  const ringtoneIntervalRef = useRef<number | null>(null);
  const ringtoneStopTimeoutRef = useRef<number | null>(null);
  const ringtoneOscillatorsRef = useRef<OscillatorNode[]>([]);
  const hasInitializedRef = useRef(false);
  const isRegisteringRef = useRef(false);
  const registeredExtensionRef = useRef<string | null>(null);
  const incomingEnabledRef = useRef(incomingEnabled);
  const activeSessionKeyRef = useRef<string | null>(null);
  const sessionEndHandledRef = useRef<string | null>(null);
  const iceDisconnectTimerRef = useRef<number | null>(null);
  const establishTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    incomingEnabledRef.current = incomingEnabled;
  }, [incomingEnabled]);

  const clearCallTimer = () => {
    if (callTimerRef.current !== null) {
      window.clearInterval(callTimerRef.current);
      callTimerRef.current = null;
    }
  };

  const startCallTimer = () => {
    clearCallTimer();
    setCallDuration(0);
    callTimerRef.current = window.setInterval(() => {
      setCallDuration((current) => current + 1);
    }, 1000);
  };

  const clearOutboundDialTimeout = () => {
    if (outboundDialTimeoutRef.current !== null) {
      window.clearTimeout(outboundDialTimeoutRef.current);
      outboundDialTimeoutRef.current = null;
    }
  };

  const clearRtpStatsInterval = () => {
    if (rtpStatsIntervalRef.current !== null) {
      window.clearInterval(rtpStatsIntervalRef.current);
      rtpStatsIntervalRef.current = null;
    }
  };

  const clearIceDisconnectTimer = () => {
    if (iceDisconnectTimerRef.current !== null) {
      window.clearTimeout(iceDisconnectTimerRef.current);
      iceDisconnectTimerRef.current = null;
    }
  };

  const clearEstablishTimeout = () => {
    if (establishTimeoutRef.current !== null) {
      window.clearTimeout(establishTimeoutRef.current);
      establishTimeoutRef.current = null;
    }
  };

  const setNextCallState = (nextState: CallState) => {
    callStateRef.current = nextState;
    setCallState(nextState);
    window.dispatchEvent(
      new CustomEvent("ops:sip-call-state", {
        detail: {
          state: nextState,
        },
      }),
    );
  };

  useEffect(() => {
    emitBrowserSipStatus(callStatus, extension);
  }, [callStatus, extension]);

  const stopCurrentRingBurst = () => {
    ringtoneOscillatorsRef.current.forEach((oscillator) => {
      try {
        oscillator.stop();
        oscillator.disconnect();
      } catch {
        // Oscillator may already be stopped by the browser audio graph.
      }
    });
    ringtoneOscillatorsRef.current = [];

    try {
      ringtoneGainRef.current?.disconnect();
    } catch {
      // Gain node may already be disconnected.
    }
    ringtoneGainRef.current = null;
  };

  const stopRingtone = () => {
    if (ringtoneIntervalRef.current !== null) {
      window.clearInterval(ringtoneIntervalRef.current);
      ringtoneIntervalRef.current = null;
    }

    if (ringtoneStopTimeoutRef.current !== null) {
      window.clearTimeout(ringtoneStopTimeoutRef.current);
      ringtoneStopTimeoutRef.current = null;
    }

    stopCurrentRingBurst();
  };

  const playRingBurst = () => {
    if (typeof window === "undefined") return;

    const AudioContextCtor =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioContextCtor) return;

    try {
      if (!ringtoneContextRef.current || ringtoneContextRef.current.state === "closed") {
        ringtoneContextRef.current = new AudioContextCtor();
      }

      const context = ringtoneContextRef.current;
      void context.resume().catch(() => undefined);
      stopCurrentRingBurst();

      // Realistic telephone ringback: a single warm 425 Hz tone (the standard
      // ringback frequency), ~1.2 s on with soft fade in/out — not a harsh beep.
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.12, context.currentTime + 0.08);
      gain.gain.setValueAtTime(0.12, context.currentTime + 1.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 1.2);
      gain.connect(context.destination);
      ringtoneGainRef.current = gain;

      const oscillators = [425].map((frequency) => {
        const oscillator = context.createOscillator();
        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(frequency, context.currentTime);
        oscillator.connect(gain);
        oscillator.start();
        return oscillator;
      });

      ringtoneOscillatorsRef.current = oscillators;
      ringtoneStopTimeoutRef.current = window.setTimeout(stopCurrentRingBurst, 1300);
    } catch (error) {
      console.warn("[InboundCallReceiver] ringtone playback blocked", error);
    }
  };

  const startRingtone = () => {
    stopRingtone();
    playRingBurst();
    // Real ringback cadence: ~1.2 s tone, ~3 s silence (much less "beepy").
    ringtoneIntervalRef.current = window.setInterval(playRingBurst, 4200);
  };

  const setMediaFlag = (key: keyof MediaDiagnostics, value: boolean) => {
    setMediaDiagnostics((current) => ({ ...current, [key]: value }));
  };

  const stopLocalAudioStream = () => {
    if (callStateRef.current === "active") {
      console.warn("[SIP MEDIA] Skipping stopLocalAudioStream during active call");
      return;
    }
    localStreamRef.current?.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Track may already be stopped by the browser.
      }
    });
    localStreamRef.current = null;
  };

  const getOrCreateLocalStream = async () => {
    if (
      localStreamRef.current &&
      localStreamRef.current.getAudioTracks().some((track) => track.readyState === "live")
    ) {
      return localStreamRef.current;
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });

    stream.getAudioTracks().forEach((track) => {
      track.enabled = true;
    });

    localStreamRef.current = stream;

    console.log("[SIP MEDIA] microphone stream ready", stream.getAudioTracks().map((track) => ({
      label: track.label,
      enabled: track.enabled,
      muted: track.muted,
      readyState: track.readyState,
    })));

    setMediaFlag("microphonePermissionGranted", true);
    return stream;
  };

  const getPeerConnection = (session: SipInvitation) =>
    session.sessionDescriptionHandler?.peerConnection || null;

  const finalizeCallSessionEnd = (
    session: SipInvitation,
    options?: { phase?: "ended" | "rejected" },
  ) => {
    const sessionKey = activeSessionKeyRef.current;
    if (!sessionKey || sessionEndHandledRef.current === sessionKey) return;
    if (currentSessionRef.current !== session && incomingCallRef.current !== session) return;

    sessionEndHandledRef.current = sessionKey;
    clearEstablishTimeout();
    clearIceDisconnectTimer();

    const caller = extractCaller(session);
    const wasActive = callStateRef.current === "active";
    const direction = callDirectionRef.current;

    stopRingtone();
    setIsConnectingCall(false);

    if (direction === "inbound") {
      emitInboundCallEvent({
        phase: options?.phase || (wasActive ? "ended" : "rejected"),
        callerName: caller.name,
        callerExt: caller.ext,
      });
    }

    resetCallUi({ force: true });
    setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
  };

  const scheduleIceDisconnectEnd = (session: SipInvitation) => {
    if (callStateRef.current !== "active") return;

    clearIceDisconnectTimer();
    iceDisconnectTimerRef.current = window.setTimeout(() => {
      const pc = getPeerConnection(session);
      if (!pc || currentSessionRef.current !== session || callStateRef.current !== "active") return;
      if (pc.iceConnectionState === "failed") {
        console.warn("[SIP MEDIA] ending call after ICE failure", pc.iceConnectionState);
        endInboundCallRef.current(session, { phase: "ended" });
      }
    }, 4000);
  };

  const attachPeerConnectionLifecycle = (session: SipInvitation, pc: RTCPeerConnection) => {
    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      console.log("[SIP MEDIA] ICE state", iceState);

      if (iceState === "failed" && callStateRef.current === "active") {
        endInboundCallRef.current(session, { phase: "ended" });
        return;
      }

      if (iceState === "disconnected" && callStateRef.current === "active") {
        scheduleIceDisconnectEnd(session);
        return;
      }

      if (iceState === "connected" || iceState === "completed") {
        clearIceDisconnectTimer();
      }
    };

    pc.onconnectionstatechange = () => {
      console.log("[SIP MEDIA] PC state", pc.connectionState);
    };
  };

  const playRemoteAudioFromPeerConnection = async (session: SipInvitation) => {
    const audio = remoteAudioRef.current;
    const pc = getPeerConnection(session);
    if (!audio || !pc) return false;

    let remoteStream = remoteStreamRef.current;
    if (!remoteStream) {
      remoteStream = new MediaStream();
      remoteStreamRef.current = remoteStream;
    }

    pc.getReceivers().forEach((receiver) => {
      if (
        receiver.track?.kind === "audio" &&
        !remoteStream.getTracks().some((track) => track.id === receiver.track?.id)
      ) {
        remoteStream.addTrack(receiver.track);
      }
    });

    if (remoteStream.getAudioTracks().length === 0) {
      return false;
    }

    if (audio.srcObject !== remoteStream) {
      audio.srcObject = remoteStream;
    }

    audio.autoplay = true;
    audio.setAttribute("playsinline", "true");
    audio.muted = false;
    audio.volume = 1;
    setMediaFlag("remoteAudioTrackReceived", true);

    try {
      await audio.play();
      setNeedsAudioUnlock(false);
      setShowEnableAudioButton(false);
      setMediaFlag("remoteAudioPlaying", true);
      return true;
    } catch (error) {
      console.error("[SIP MEDIA] remote audio play failed", error);
      setNeedsAudioUnlock(true);
      setShowEnableAudioButton(true);
      setMediaFlag("remoteAudioPlaying", false);
      return false;
    }
  };

  const bindSessionMedia = async (session: SipInvitation) => {
    const localStream = await getOrCreateLocalStream();

    const bind = async () => {
      const pc = session.sessionDescriptionHandler?.peerConnection;

      if (!pc) {
        console.warn("[SIP MEDIA] peerConnection not ready yet");
        return false;
      }

      const localTrack = localStream.getAudioTracks()[0];

      if (!localTrack) {
        console.error("[SIP MEDIA] no local audio track");
        return false;
      }

      localTrack.enabled = true;

      const existingSender = pc.getSenders().find((sender) => sender.track?.kind === "audio");

      if (existingSender) {
        if (existingSender.track !== localTrack) {
          await existingSender.replaceTrack(localTrack);
        }
      } else {
        pc.addTrack(localTrack, localStream);
      }

      pc.ontrack = async (event) => {
        const audio = remoteAudioRef.current;

        if (!audio) {
          console.error("[SIP MEDIA] remote audio element missing");
          return;
        }

        const remoteStream = event.streams?.[0] || remoteStreamRef.current || new MediaStream();

        if (!event.streams?.[0] && event.track.kind === "audio") {
          remoteStream.addTrack(event.track);
        }

        remoteStreamRef.current = remoteStream;

        if (audio.srcObject !== remoteStream) {
          audio.srcObject = remoteStream;
        }

        audio.autoplay = true;
        audio.setAttribute("playsinline", "true");
        audio.muted = false;
        audio.volume = 1;

        setMediaFlag("remoteAudioTrackReceived", true);

        // If REAL audio (early media: ringback / busy / "line closed" announcement,
        // or the answered call) is actually flowing, drop the synthesized ringback
        // so only the real audio is heard. If nothing flows (PBX sends no early
        // media / off-VPN), the ringback keeps playing so it's never silent.
        window.setTimeout(async () => {
          try {
            const stats = await pc.getStats();
            let inboundAudioBytes = 0;
            stats.forEach((report: Record<string, unknown>) => {
              if (
                report.type === "inbound-rtp" &&
                (report.kind === "audio" || report.mediaType === "audio")
              ) {
                inboundAudioBytes += Number(report.bytesReceived || 0);
              }
            });
            if (inboundAudioBytes > 3000) stopRingtone();
          } catch {
            /* ignore */
          }
        }, 700);

        try {
          await audio.play();
          setNeedsAudioUnlock(false);
          setShowEnableAudioButton(false);
          setMediaFlag("remoteAudioPlaying", true);
          console.log("[SIP MEDIA] remote audio playing");
        } catch (error) {
          console.error("[SIP MEDIA] remote audio play failed", error);
          setNeedsAudioUnlock(true);
          setShowEnableAudioButton(true);
          setMediaFlag("remoteAudioPlaying", false);
        }
      };

      await playRemoteAudioFromPeerConnection(session);

      if (rtpStatsIntervalRef.current) {
        window.clearInterval(rtpStatsIntervalRef.current);
      }

      rtpStatsIntervalRef.current = window.setInterval(() => {
        if (callStateRef.current !== "active") return;
        void playRemoteAudioFromPeerConnection(session);
      }, 1500);

      attachPeerConnectionLifecycle(session, pc);

      setMediaFlag("localAudioTrackAttached", true);
      setNoAudioWarning(false);

      // Media-health check: if no audio is being received a few seconds into an
      // established call, the RTP path is broken — almost always because the
      // agent is off-VPN (signaling goes via the tunnel, audio needs the VPN).
      window.setTimeout(async () => {
        try {
          const s = await pc.getStats();
          let inboundBytes = 0;
          s.forEach((r) => {
            if (r.type === "inbound-rtp" && (r as { kind?: string }).kind === "audio") {
              inboundBytes += Number((r as { bytesReceived?: number }).bytesReceived || 0);
            }
          });
          if (pc.connectionState === "connected" || pc.iceConnectionState === "connected") {
            setNoAudioWarning(inboundBytes === 0);
          }
        } catch {
          /* ignore */
        }
      }, 8000);

      console.log("[SIP MEDIA] senders", pc.getSenders().map((sender) => ({
        kind: sender.track?.kind,
        label: sender.track?.label,
        enabled: sender.track?.enabled,
        readyState: sender.track?.readyState,
      })));

      window.setTimeout(async () => {
        const stats = await pc.getStats();

        stats.forEach((report) => {
          if (report.type === "outbound-rtp" && report.kind === "audio") {
            console.log("[SIP MEDIA] outbound audio", {
              packetsSent: report.packetsSent,
              bytesSent: report.bytesSent,
            });
            setMediaFlag("localRtpSending", Number(report.packetsSent || 0) > 0);
          }

          if (report.type === "inbound-rtp" && report.kind === "audio") {
            console.log("[SIP MEDIA] inbound audio", {
              packetsReceived: report.packetsReceived,
              bytesReceived: report.bytesReceived,
            });
          }

          if (report.type === "candidate-pair" && report.state === "succeeded") {
            console.log("[SIP MEDIA] selected candidate pair", report);
          }
        });
      }, 3000);

      return true;
    };

    if (await bind()) return;

    let tries = 0;

    if (mediaBindIntervalRef.current) {
      window.clearInterval(mediaBindIntervalRef.current);
    }

    mediaBindIntervalRef.current = window.setInterval(async () => {
      tries += 1;

      if (await bind()) {
        if (mediaBindIntervalRef.current) {
          window.clearInterval(mediaBindIntervalRef.current);
          mediaBindIntervalRef.current = null;
        }
        return;
      }

      if (tries >= 50) {
        if (mediaBindIntervalRef.current) {
          window.clearInterval(mediaBindIntervalRef.current);
          mediaBindIntervalRef.current = null;
        }
        console.error("[SIP MEDIA] failed to bind media after retries");
      }
    }, 100);
  };

  const resetCallUi = (options?: { force?: boolean }) => {
    if (!options?.force && callStateRef.current === "active") {
      console.warn("[SIP MEDIA] Skipping resetCallUi during active call");
      return;
    }
    clearCallTimer();
    clearOutboundDialTimeout();
    clearRtpStatsInterval();
    clearIceDisconnectTimer();
    clearEstablishTimeout();
    stopRingtone();
    setIsConnectingCall(false);
    setNextCallState("idle");
    stopLocalAudioStream();
    setMediaDiagnostics(emptyMediaDiagnostics);
    setShowEnableAudioButton(false);
    setNeedsAudioUnlock(false);
    setIsMicMuted(false);
    setIsSpeakerOn(false);
    // Tear down the loudspeaker (Web Audio) route and unmute the audio element.
    if (loudspeakerCtxRef.current) {
      try {
        loudspeakerCtxRef.current.src.disconnect();
        void loudspeakerCtxRef.current.ctx.close().catch(() => undefined);
      } catch {
        /* ignore */
      }
      loudspeakerCtxRef.current = null;
    }
    if (remoteAudioRef.current) remoteAudioRef.current.muted = false;
    setCallDuration(0);
    setCallDirection("inbound");
    callDirectionRef.current = "inbound";
    setIncomingCall(null);
    setHasActiveSession(false);
    incomingCallRef.current = null;
    currentSessionRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    remoteStreamRef.current = null;
    if (mediaBindIntervalRef.current) {
      window.clearInterval(mediaBindIntervalRef.current);
      mediaBindIntervalRef.current = null;
    }
  };

  const cleanupSip = async (options?: { fullStop?: boolean }) => {
    const runCleanup = async () => {
      const activeInvitation = currentSessionRef.current || incomingCallRef.current;
      console.warn("SIP CLEANUP CALLED", {
        hasActiveSession: !!activeInvitation,
        sessionState: activeInvitation?.state,
      });

      if (activeInvitation && callStateRef.current !== "idle") {
        console.warn("SIP cleanup skipped because an active call session is still running.");
        return;
      }

      if (activeInvitation) {
        try {
          await activeInvitation.reject();
        } catch {
          // The invitation may already be answered or terminated.
        }

        try {
          await activeInvitation.dispose?.();
          await activeInvitation.destroy?.();
        } catch (error) {
          console.warn("[InboundCallReceiver] invitation cleanup failed", error);
        }
      }

      resetCallUi();

      if (!options?.fullStop) return;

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
      registeredExtensionRef.current = null;
      sharedUserAgent = null;
      sharedRegisterer = null;
      sharedRegisteredExtension = null;
    };

    sipCleanupBarrier = sipCleanupBarrier.then(runCleanup, runCleanup);
    await sipCleanupBarrier;
  };

  const registerAgent = async (nextExtension = extension, options?: { force?: boolean }) => {
    if (NO_PHONE_USERNAMES.has(getCurrentUsername())) return;
    const forcedMappedExtension = getMappedExtensionFromUsername();
    const effectiveExtension = (forcedMappedExtension || nextExtension || "102").replace(/[^\d]/g, "");
    const authorizationPassword = getAuthorizationPassword(effectiveExtension);
    const connectionConfig = getSipConnectionConfig();
    const m5000ConfigError = validateM5000SipConfig(effectiveExtension, connectionConfig);

    if (m5000ConfigError) {
      setCallStatus(m5000ConfigError);
      return;
    }

    if (!authorizationPassword) {
      setCallStatus(`Registration blocked: missing SIP secret for extension ${effectiveExtension}.`);
      return;
    }

    // Desktop app: register via the native PJSIP softphone (SIP/UDP to the PBX over
    // the LAN/VPN) instead of the browser WebSocket. Reuses the same extension+secret.
    const nativePhone = getNativePhone();
    if (nativePhone) {
      setExtension(effectiveExtension);
      registeredExtensionRef.current = effectiveExtension;
      window.localStorage.setItem("ops_matrix_sip_extension", effectiveExtension);
      window.localStorage.setItem("it_webrtc_inbound_extension", effectiveExtension);
      void nativePhone.register(effectiveExtension, authorizationPassword, connectionConfig.domain);
      // Optimistic — the native "reg" event refines this (and downgrades on failure).
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
      return;
    }

    if (
      !options?.force &&
      sharedUserAgent &&
      sharedRegisterer &&
      sharedRegisteredExtension === effectiveExtension
    ) {
      userAgentRef.current = sharedUserAgent;
      registererRef.current = sharedRegisterer;
      registeredExtensionRef.current = sharedRegisteredExtension;
      setExtension(effectiveExtension);
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
      return;
    }

    if (isRegisteringRef.current) return;
    isRegisteringRef.current = true;

    setExtension(effectiveExtension);
    setIsRegistering(true);
    setCallStatus("Connecting to FreePBX WebSocket...");

    try {
      await sipCleanupBarrier;
      if (userAgentRef.current || registererRef.current || options?.force) {
        await cleanupSip({ fullStop: true });
      }
      const SIP = sipModuleRef.current ?? (await import("sip.js"));
      sipModuleRef.current = SIP;

      const uri = SIP.UserAgent.makeURI(`sip:${effectiveExtension}@${connectionConfig.domain}`);

      if (!uri) {
        throw new Error("Unable to build SIP URI.");
      }

      let lastRegistrationError: unknown = null;

      for (const websocketServer of connectionConfig.websocketServers) {
        try {
          setCallStatus(`Connecting to FreePBX WebSocket (${websocketServer})...`);

          if (process.env.NODE_ENV !== "production") {
            console.info("[InboundCallReceiver] SIP registration config", {
              extension: effectiveExtension,
              websocketServer,
              domain: connectionConfig.domain,
            });
          }

          const userAgent = new SIP.UserAgent({
            uri,
            transportOptions: {
              server: websocketServer,
            },
            authorizationUsername: effectiveExtension,
            authorizationPassword,
            displayName: defaultConfig.displayName,
            delegate: {
              onInvite: (invitation) => {
                const sipInvitation = invitation as unknown as SipInvitation;
                activeUiHandlers?.handleInvite(sipInvitation, SIP);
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
          sharedUserAgent = userAgent;
          sharedRegisterer = registerer;

          await userAgent.start();
          await registerer.register();
          lastRegistrationError = null;
          break;
        } catch (error) {
          lastRegistrationError = error;
          console.warn(
            `[InboundCallReceiver] registration failed on ${websocketServer}`,
            error,
          );
          await cleanupSip({ fullStop: true });
        }
      }

      if (lastRegistrationError) {
        throw lastRegistrationError;
      }

      registeredExtensionRef.current = effectiveExtension;
      sharedRegisteredExtension = effectiveExtension;
      const brand = getCurrentCallCenterBrand();
      if (brand) {
        window.localStorage.setItem(
          scopedCallCenterStorageKey(brand, "ops_matrix_sip_extension"),
          effectiveExtension,
        );
        window.localStorage.setItem(
          scopedCallCenterStorageKey(brand, "it_webrtc_inbound_extension"),
          effectiveExtension,
        );
      }
      window.localStorage.setItem("ops_matrix_sip_extension", effectiveExtension);
      window.localStorage.setItem("it_webrtc_inbound_extension", effectiveExtension);
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
      void getOrCreateLocalStream().catch(() => undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown SIP error";
      console.error("[InboundCallReceiver] registration failed", error);
      setCallStatus(`Registration failed: ${message}`);
    } finally {
      isRegisteringRef.current = false;
      setIsRegistering(false);
    }
  };

  useEffect(() => {
    if (!hasActiveSession && callState !== "active") setNoAudioWarning(false);
  }, [hasActiveSession, callState]);

  useEffect(() => {
    setIsMounted(true);

    if (hasInitializedRef.current) return;
    hasInitializedRef.current = true;

    activeUiHandlers = {
      handleInvite: (sipInvitation, SIP) => {
        if (!incomingEnabledRef.current) {
          void sipInvitation.reject().catch(() => undefined);
          setCallStatus("Incoming calls disabled for this workspace.");
          return;
        }

        incomingCallRef.current = sipInvitation;
        currentSessionRef.current = sipInvitation;
        activeSessionKeyRef.current = `session-${Date.now()}`;
        sessionEndHandledRef.current = null;
        setIsConnectingCall(false);
        setIncomingCall(sipInvitation);
        setHasActiveSession(true);
        setCallDirection("inbound");
        callDirectionRef.current = "inbound";
        setNextCallState("ringing");
        setCallDuration(0);
        setCallerInfo(extractCaller(sipInvitation));
        setCallStatus(`Incoming call from Ring Group ${defaultConfig.ringGroup}`);
        startRingtone();
        emitInboundCallEvent({
          phase: "ringing",
          callerName: extractCaller(sipInvitation).name,
          callerExt: extractCaller(sipInvitation).ext,
        });

        sipInvitation.stateChange?.addListener((state) => {
          if (currentSessionRef.current !== sipInvitation) return;
          const sessionState = normalizeSessionState(state);

          if (sessionState === normalizeSessionState(SIP.SessionState.Established)) {
            clearEstablishTimeout();
            setIsConnectingCall(false);
            stopRingtone();

            if (callStateRef.current !== "active") {
              void bindSessionMediaRef.current(sipInvitation).catch((error) =>
                console.error("[SIP MEDIA] bindSessionMedia failed", error),
              );
              void playRemoteAudioRef.current(sipInvitation);
              setNextCallState("active");
              startCallTimer();
              setCallStatus("In Call (Active)");
              emitInboundCallEvent({
                phase: "active",
                callerName: extractCaller(sipInvitation).name,
                callerExt: extractCaller(sipInvitation).ext,
              });
            } else {
              void bindSessionMediaRef.current(sipInvitation).catch((error) =>
                console.error("[SIP MEDIA] bindSessionMedia failed", error),
              );
              void playRemoteAudioRef.current(sipInvitation);
            }
          }

          if (
            sessionState === normalizeSessionState(SIP.SessionState.Terminated) ||
            sessionState === normalizeSessionState(SIP.SessionState.Terminating)
          ) {
            endInboundCallRef.current(sipInvitation, {
              phase: callStateRef.current === "active" ? "ended" : "rejected",
            });
          }
        });
      },
    };

    const storedExtension = getStoredExtension();
    setExtension(storedExtension);
    void registerAgent(storedExtension);

    const handleSipLogout = () => {
      // Desktop softphone: fully stop pjsua so the NEXT agent doesn't inherit this
      // agent's extension (a killed session must NOT keep registering the old line).
      const np = getNativePhone();
      if (np) {
        nativeCallActiveRef.current = false;
        void np.stop();
      }
      registeredExtensionRef.current = null;
      void cleanupSip({ fullStop: true });
    };

    window.addEventListener("ops:sip-logout", handleSipLogout);

    const handleSipReregister = (event: Event) => {
      const requestedExtension = (event as CustomEvent<{ extension?: string }>).detail?.extension;
      const mappedExtension = getMappedExtensionFromUsername();
      const nextExtension = (mappedExtension || requestedExtension || getStoredExtension()).replace(
        /[^\d]/g,
        "",
      );
      if (!nextExtension) return;
      setExtension(nextExtension);
      void registerAgent(nextExtension, { force: true });
    };

    window.addEventListener("ops:sip-reregister", handleSipReregister);

    return () => {
      hasInitializedRef.current = false;
      if (activeUiHandlers?.handleInvite) activeUiHandlers = null;
      clearCallTimer();
      stopRingtone();
      window.removeEventListener("ops:sip-logout", handleSipLogout);
      window.removeEventListener("ops:sip-reregister", handleSipReregister);
      clearOutboundDialTimeout();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleOutboundCall = async (event: Event) => {
      const detail = (event as CustomEvent<OutboundCallDetail>).detail;
      const originalTarget = detail?.ext || "";
      const targetExtension = shouldUseBirdieDialNormalization()
        ? normalizeDialNumberForBirdie(originalTarget)
        : normalizeDialNumberForEgypt(originalTarget);
      if (!targetExtension) return;

      // Desktop app: dial through the native softphone. pjsua owns the audio (incl.
      // real ringback), so no browser mic/ringtone here. Call state comes back via
      // the native "callstate" events (see the native effect below).
      const nativeDial = getNativePhone();
      if (nativeDial) {
        const caller = { name: detail.name || `Extension ${targetExtension}`, ext: targetExtension };
        nativeCallerRef.current = caller;
        nativeCallActiveRef.current = true;
        incomingCallRef.current = null;
        setIncomingCall(null);
        setHasActiveSession(true);
        setCallDirection("outbound");
        callDirectionRef.current = "outbound";
        setCallDuration(0);
        setCallerInfo(caller);
        setNextCallState("ringing");
        setCallStatus(`Calling ${targetExtension}...`);
        emitOutboundCallState({ state: "Calling", name: caller.name, ext: targetExtension, message: `Calling ${targetExtension}...` });
        void nativeDial.dial(targetExtension);
        emitOutboundCallState({ state: "Ringing", name: caller.name, ext: targetExtension, message: `Ringing ${targetExtension}...` });
        return;
      }

      try {
        if (currentSessionRef.current) {
          await handleHangupRef.current();
        }

        const SIP = sipModuleRef.current ?? (await import("sip.js"));
        sipModuleRef.current = SIP;

        let userAgent = (userAgentRef.current || sharedUserAgent) as SipUserAgentInstance | null;
        if (!userAgent) {
          const message = "SIP is not registered. Please wait before calling.";
          setCallStatus(message);
          emitOutboundCallState({
            state: "Failed",
            name: detail.name || `Extension ${targetExtension}`,
            ext: targetExtension,
            message,
          });
          return;
        }

        if (userAgent.isConnected && !userAgent.isConnected()) {
          setCallStatus("SIP line is reconnecting. Please try the call again in a moment.");
          await registerAgent(extension, { force: true });
          userAgent = (userAgentRef.current || sharedUserAgent) as SipUserAgentInstance | null;

          if (!userAgent?.isConnected?.()) {
            const message = "Outbound call blocked: SIP WebSocket is not connected.";
            setCallStatus(message);
            emitOutboundCallState({
              state: "Failed",
              name: detail.name || `Extension ${targetExtension}`,
              ext: targetExtension,
              message,
            });
            return;
          }
        }

        const connectionConfig = getSipConnectionConfig();
        const currentExtension = registeredExtensionRef.current || extension;
        const m5000ConfigError = validateM5000SipConfig(currentExtension, connectionConfig);

        if (m5000ConfigError) {
          setCallStatus(m5000ConfigError);
          emitOutboundCallState({
            state: "Failed",
            name: detail.name || `Extension ${targetExtension}`,
            ext: targetExtension,
            message: m5000ConfigError,
          });
          return;
        }

        const targetUri = SIP.UserAgent.makeURI(
          `sip:${targetExtension}@${connectionConfig.domain}`,
        );

        if (!targetUri) {
          throw new Error("Unable to build outbound SIP URI.");
        }

        if (process.env.NODE_ENV !== "production") {
          console.info("[InboundCallReceiver] Outbound dial", {
            originalNumber: originalTarget,
            normalizedNumber: targetExtension,
            extension: currentExtension,
            websocketUrl: connectionConfig.websocketServers[0],
            domain: connectionConfig.domain,
          });
        }

        await getOrCreateLocalStream();

        const inviter = new SIP.Inviter(userAgent as never, targetUri, {
          sessionDescriptionHandlerOptions: sessionMediaOptions,
        }) as unknown as SipInvitation & { invite: () => Promise<void> };

        currentSessionRef.current = inviter;
        incomingCallRef.current = null;
        setIncomingCall(null);
        setHasActiveSession(true);
        setCallDirection("outbound");
        callDirectionRef.current = "outbound";
        setNextCallState("ringing");
        setCallDuration(0);
        setCallerInfo({
          name: detail.name || `Extension ${targetExtension}`,
          ext: targetExtension,
        });
        setCallStatus(`Calling ${targetExtension}...`);
        emitOutboundCallState({
          state: "Calling",
          name: detail.name || `Extension ${targetExtension}`,
          ext: targetExtension,
          message: `Calling ${targetExtension}...`,
        });
        // Play a ringback tone as feedback while it rings. If the PBX sends REAL
        // early media (ringback / busy / "line closed" announcement), ontrack stops
        // this synthesized tone immediately so the real audio is heard instead.
        startRingtone();
        clearOutboundDialTimeout();
        let hasConnected = false;
        let rejectMessage = ""; // set from the SIP failure code (busy/off/rejected...)

        void bindSessionMedia(inviter).catch((error) =>
          console.error("[SIP MEDIA] bindSessionMedia failed during invite", error),
        );

        inviter.stateChange?.addListener((state) => {
          if (currentSessionRef.current !== inviter) return;
          const sessionState = normalizeSessionState(state);

          if (sessionState === normalizeSessionState(SIP.SessionState.Established)) {
            hasConnected = true;
            clearOutboundDialTimeout();
            stopRingtone();
            void bindSessionMedia(inviter).catch((error) =>
              console.error("[SIP MEDIA] bindSessionMedia failed during Established", error),
            );
            void playRemoteAudioFromPeerConnection(inviter);
            setNextCallState("active");
            startCallTimer();
            setCallStatus("Outbound Call Connected");
            emitOutboundCallState({
              state: "Connected",
              name: detail.name || `Extension ${targetExtension}`,
              ext: targetExtension,
              message: "Connected",
            });
          }

          if (
            sessionState === normalizeSessionState(SIP.SessionState.Terminated) ||
            sessionState === normalizeSessionState(SIP.SessionState.Terminating)
          ) {
            setNextCallState("idle");
            resetCallUi({ force: true });
            const nextState = hasConnected ? "Ended" : "Failed";
            const message = hasConnected ? "تم إنهاء المكالمة" : rejectMessage || "تعذّر الاتصال";
            setCallStatus(message);
            emitOutboundCallState({
              state: nextState,
              name: detail.name || `Extension ${targetExtension}`,
              ext: targetExtension,
              message,
            });
          }
        });

        type InviteWithDelegate = (options: {
          requestDelegate: {
            onReject: (response: { message?: { statusCode?: number } }) => void;
          };
        }) => Promise<unknown>;
        await (inviter.invite as unknown as InviteWithDelegate)({
          requestDelegate: {
            // Real network response for the outbound call (busy / off / rejected...).
            onReject: (response) => {
              const code = Number(response?.message?.statusCode ?? 0);
              rejectMessage = sipRejectMessage(code);
              stopRingtone();
              setCallStatus(rejectMessage);
              emitOutboundCallState({
                state: "Failed",
                name: detail.name || `Extension ${targetExtension}`,
                ext: targetExtension,
                message: rejectMessage,
              });
            },
          },
        });
        emitOutboundCallState({
          state: "Ringing",
          name: detail.name || `Extension ${targetExtension}`,
          ext: targetExtension,
          message: `Ringing ${targetExtension}...`,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Outbound call failed";
        console.error("[InboundCallReceiver] outbound call failed", error);
        resetCallUi();
        setCallStatus(message);
        emitOutboundCallState({
          state: "Failed",
          name: detail.name || `Extension ${targetExtension}`,
          ext: targetExtension,
          message,
        });
      }
    };

    const handleExternalHangup = () => {
      void handleHangupRef.current();
    };

    window.addEventListener("ops:sip-outbound-call", handleOutboundCall);
    window.addEventListener("ops:sip-hangup", handleExternalHangup);
    return () => {
      window.removeEventListener("ops:sip-outbound-call", handleOutboundCall);
      window.removeEventListener("ops:sip-hangup", handleExternalHangup);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveExtension = () => {
    const forcedMappedExtension = getMappedExtensionFromUsername();
    const cleaned = (forcedMappedExtension || extension).replace(/[^\d]/g, "");
    setExtension(cleaned || "102");
    void registerAgent(cleaned || "102");
  };

  const handleAnswer = async () => {
    // Native softphone: answer via pjsua; the "callstate: active" event finishes the UI.
    const nativeAns = getNativePhone();
    if (nativeAns && nativeCallActiveRef.current) {
      stopRingtone();
      setIsConnectingCall(true);
      setCallStatus("Answering...");
      void nativeAns.answer();
      return;
    }

    const session = currentSessionRef.current;
    if (!session) return;

    try {
      stopRingtone();
      setIsConnectingCall(true);
      setCallStatus("Requesting microphone access...");
      await getOrCreateLocalStream();
      await session.accept({
        sessionDescriptionHandlerOptions: sessionMediaOptions,
      });
      await bindSessionMedia(session);
      await playRemoteAudioFromPeerConnection(session);
      setIsConnectingCall(false);
      setNextCallState("active");
      startCallTimer();
      setCallStatus("In Call (Active)");
      emitInboundCallEvent({
        phase: "active",
        callerName: callerInfo.name,
        callerExt: callerInfo.ext,
      });
    } catch (error) {
      setIsConnectingCall(false);
      clearEstablishTimeout();
      const message = error instanceof Error ? error.message : "Microphone access failed";
      console.error("[InboundCallReceiver] answer failed", error);
      setCallStatus(`Answer failed: ${message}`);
    }
  };

  const handleReject = async () => {
    // Native softphone: reject via pjsua AND reset the UI immediately.
    const nativeRej = getNativePhone();
    if (nativeRej && nativeCallActiveRef.current) {
      stopRingtone();
      const caller = nativeCallerRef.current;
      void nativeRej.hangup();
      nativeCallActiveRef.current = false;
      emitInboundCallEvent({ phase: "rejected", callerName: caller.name, callerExt: caller.ext });
      setNextCallState("idle");
      resetCallUi({ force: true });
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
      return;
    }

    if (!currentSessionRef.current) return;

    const caller = callerInfo;
    try {
      stopRingtone();
      await currentSessionRef.current.reject();
    } catch (error) {
      console.warn("[InboundCallReceiver] reject failed", error);
    } finally {
      sessionEndHandledRef.current = activeSessionKeyRef.current;
      emitInboundCallEvent({
        phase: "rejected",
        callerName: caller.name,
        callerExt: caller.ext,
      });
      setIsConnectingCall(false);
      clearEstablishTimeout();
      resetCallUi({ force: true });
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
    }
  };

  // Blind-transfer the customer to the Technical Support ring group. The server
  // locates the agent's live channel by their SIP extension, moves the customer
  // there, and the agent drops out — the customer keeps talking.
  const handleTransferToSupport = async () => {
    if (transferringCall) return;
    setTransferringCall(true);
    setTransferMsg("");
    try {
      const r = await fetch("/api/calls/transfer-to-support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extension: registeredExtensionRef.current || extension }),
      });
      const j = await r.json();
      setTransferMsg(j.ok ? "✅ تم تحويل المكالمة للدعم الفني" : j.message || "تعذّر التحويل");
    } catch {
      setTransferMsg("تعذّر التحويل");
    } finally {
      setTransferringCall(false);
      window.setTimeout(() => setTransferMsg(""), 6000);
    }
  };

  const handleHangup = async () => {
    // Native softphone: hang up via pjsua AND reset the UI immediately (don't wait for
    // pjsua's async DISCONNECTED event — the button must always close the call).
    const nativeHang = getNativePhone();
    if (nativeHang && nativeCallActiveRef.current) {
      const wasActive = callStateRef.current === "active";
      const dir = callDirectionRef.current;
      const c = nativeCallerRef.current;
      stopRingtone();
      void nativeHang.hangup();
      nativeCallActiveRef.current = false;
      if (dir === "inbound") {
        emitInboundCallEvent({ phase: wasActive ? "ended" : "rejected", callerName: c.name, callerExt: c.ext });
      } else {
        emitOutboundCallState({
          state: wasActive ? "Ended" : "Failed",
          name: c.name,
          ext: c.ext,
          message: wasActive ? "تم إنهاء المكالمة" : "تم الإلغاء",
        });
      }
      setNextCallState("idle");
      resetCallUi({ force: true });
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
      return;
    }

    const session = currentSessionRef.current;
    const currentCallState = callStateRef.current;
    const direction = callDirectionRef.current;
    const caller = callerInfo;

    if (!session) {
      setNextCallState("idle");
      resetCallUi({ force: true });
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
      return;
    }

    try {
      stopRingtone();
      clearOutboundDialTimeout();
      if (direction === "inbound") {
        if (currentCallState === "active" && session.bye) {
          await session.bye();
        } else if (session.reject) {
          await session.reject();
        } else if (session.terminate) {
          await session.terminate();
        }
      } else if (currentCallState === "active" && session.bye) {
        await session.bye();
      } else if (direction === "outbound" && session.cancel) {
        await session.cancel();
      } else if (session.terminate) {
        await session.terminate();
      } else if (session.bye) {
        await session.bye();
      } else {
        await session.reject();
      }
    } catch (error) {
      console.warn("[InboundCallReceiver] hangup failed", error);
    } finally {
      if (direction === "inbound") {
        sessionEndHandledRef.current = activeSessionKeyRef.current;
        emitInboundCallEvent({
          phase: currentCallState === "active" ? "ended" : "rejected",
          callerName: caller.name,
          callerExt: caller.ext,
        });
      }
      setIsConnectingCall(false);
      clearEstablishTimeout();
      setNextCallState("idle");
      resetCallUi({ force: true });
      setCallStatus(`Registered & Waiting for Calls (Ring Group ${defaultConfig.ringGroup})...`);
    }
  };

  handleHangupRef.current = handleHangup;
  endInboundCallRef.current = finalizeCallSessionEnd;
  bindSessionMediaRef.current = bindSessionMedia;
  playRemoteAudioRef.current = playRemoteAudioFromPeerConnection;

  // Native softphone (desktop app): translate pjsua call events into the same UI
  // state + ops:sip-* events the WebRTC path emits, so every consumer works unchanged.
  useEffect(() => {
    const np = getNativePhone();
    if (!np) return;
    const ringGroup = defaultConfig.ringGroup;
    const off = np.onEvent((e) => {
      if (e.type === "reg") {
        if (e.status === "registered") {
          setCallStatus(`Registered & Waiting for Calls (Ring Group ${ringGroup})...`);
        } else if (e.status === "failed") {
          setCallStatus("Registration failed (native softphone) — check the extension secret / VPN.");
        } else if (e.status === "unregistered") {
          setCallStatus("Softphone disconnected.");
        }
        return;
      }
      if (e.type === "incoming") {
        if (!incomingEnabledRef.current) {
          void np.hangup();
          return;
        }
        const caller: CallerInfo = {
          name: e.name || e.number || "Unknown Caller",
          ext: e.number || "Unknown",
        };
        nativeCallerRef.current = caller;
        nativeCallActiveRef.current = true;
        setCallDirection("inbound");
        callDirectionRef.current = "inbound";
        setCallerInfo(caller);
        setHasActiveSession(true);
        setNextCallState("ringing");
        setCallStatus("Incoming call...");
        emitInboundCallEvent({ phase: "ringing", callerName: caller.name, callerExt: caller.ext });
        return;
      }
      if (e.type === "callstate") {
        const caller = nativeCallerRef.current;
        const direction = callDirectionRef.current;
        if (e.state === "active") {
          clearOutboundDialTimeout();
          stopRingtone();
          setIsConnectingCall(false);
          setNextCallState("active");
          startCallTimer();
          if (direction === "outbound") {
            setCallStatus("Outbound Call Connected");
            emitOutboundCallState({ state: "Connected", name: caller.name, ext: caller.ext, message: "Connected" });
          } else {
            setCallStatus("In Call (Active)");
            emitInboundCallEvent({ phase: "active", callerName: caller.name, callerExt: caller.ext });
          }
        } else if (e.state === "ended") {
          const wasActive = callStateRef.current === "active";
          stopRingtone();
          if (direction === "inbound") {
            emitInboundCallEvent({
              phase: wasActive ? "ended" : "rejected",
              callerName: caller.name,
              callerExt: caller.ext,
            });
          } else {
            emitOutboundCallState({
              state: wasActive ? "Ended" : "Failed",
              name: caller.name,
              ext: caller.ext,
              message: wasActive ? "تم إنهاء المكالمة" : "تعذّر الاتصال",
            });
          }
          nativeCallActiveRef.current = false;
          resetCallUi({ force: true });
          setCallStatus(`Registered & Waiting for Calls (Ring Group ${ringGroup})...`);
        }
      }
    });
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleEnableAudio = async () => {
    const audio = remoteAudioRef.current;
    if (!audio) return;

    const session = currentSessionRef.current;
    if (session) {
      await playRemoteAudioFromPeerConnection(session);
    }

    try {
      audio.muted = false;
      audio.volume = 1;
      await audio.play();
      setShowEnableAudioButton(false);
      setNeedsAudioUnlock(false);
      setMediaFlag("remoteAudioPlaying", true);
    } catch (error) {
      console.error("[SIP MEDIA] remote audio manual play failed", error);
      setMediaFlag("remoteAudioPlaying", false);
    }
  };

  const dismissCallPopup = () => {
    void handleHangup();
  };

  // Mute / unmute the agent's mic mid-call (the customer won't hear while muted).
  const toggleMic = () => {
    const nextMuted = !isMicMuted;
    // Native softphone: mute at pjsua (drops the mic capture level to 0).
    const np = getNativePhone();
    if (np) {
      void np.mute(nextMuted);
      setIsMicMuted(nextMuted);
      return;
    }
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !nextMuted;
    setIsMicMuted(nextMuted);
  };

  // Route the remote audio to the phone LOUDSPEAKER vs the EARPIECE. On mobile the
  // browser defaults to the earpiece while the mic is active; setSinkId (Android
  // Chrome) lets us switch to the loudspeaker. iOS Safari doesn't support this.
  const applyAudioOutput = async (loud: boolean): Promise<boolean> => {
    const audio = remoteAudioRef.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!audio) return false;

    // Desktop / browsers that expose the Output Device API: pick the device.
    if (typeof audio.setSinkId === "function") {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === "audiooutput");
        let target = outputs.find((d) =>
          loud
            ? /speaker|loud|speakerphone/i.test(d.label)
            : /earpiece|receiver|handset/i.test(d.label),
        );
        if (!target) {
          target = loud
            ? outputs.find((d) => d.deviceId === "default") || outputs[0]
            : outputs.find((d) => d.deviceId !== "default") || outputs[0];
        }
        if (target) {
          await audio.setSinkId(target.deviceId);
          return true;
        }
      } catch (error) {
        console.warn("[SIP MEDIA] setSinkId failed", error);
      }
    }

    // Mobile (Android Chrome has no setSinkId): best-effort loudspeaker via Web
    // Audio — routing the remote stream through an AudioContext often lands on the
    // media/loudspeaker path instead of the earpiece.
    try {
      const stream = remoteStreamRef.current;
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (loud && stream && AudioCtx) {
        if (!loudspeakerCtxRef.current) {
          const ctx = new AudioCtx();
          const src = ctx.createMediaStreamSource(stream);
          src.connect(ctx.destination);
          loudspeakerCtxRef.current = { ctx, src };
        }
        await loudspeakerCtxRef.current.ctx.resume();
        audio.muted = true; // avoid double audio (element + web audio)
        return true;
      }
      // Revert to the normal <audio> element (earpiece/default).
      audio.muted = false;
      if (loudspeakerCtxRef.current) {
        loudspeakerCtxRef.current.src.disconnect();
        await loudspeakerCtxRef.current.ctx.close().catch(() => undefined);
        loudspeakerCtxRef.current = null;
      }
      return !loud;
    } catch (error) {
      console.warn("[SIP MEDIA] web-audio loudspeaker failed", error);
      audio.muted = false;
      return false;
    }
  };

  const toggleSpeaker = () => {
    const next = !isSpeakerOn;
    setIsSpeakerOn(next);
    void applyAudioOutput(next);
  };

  useEffect(() => {
    const mobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    setIsMobileDevice(mobile);
    // Show the speaker toggle if the browser can switch output (desktop) OR it's a
    // phone (where we attempt the Web Audio loudspeaker route).
    setSpeakerSupported(
      (typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype) || mobile,
    );
  }, []);

  // On mobile, default the call audio to the LOUDSPEAKER once connected (browsers
  // otherwise route it to the tiny earpiece while the mic is live).
  const speakerAppliedRef = useRef(false);
  useEffect(() => {
    if (callState !== "active") {
      speakerAppliedRef.current = false;
      return;
    }
    if (speakerAppliedRef.current || !speakerSupported) return;
    const isMobile = /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (!isMobile) return;
    speakerAppliedRef.current = true;
    setIsSpeakerOn(true);
    void applyAudioOutput(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callState, speakerSupported]);

  const isLightInboundModal = inboundModalVariant === "light";

  // Brand-aware call popup (name + colours) — Sanad (teal) / Birdie (blue) / Melsya (purple).
  const modalPathname = typeof window !== "undefined" ? window.location.pathname : "";
  const modalThemeBrand: "sanad" | "birdie" | "melsya" = modalPathname.includes(
    "call-center-melsya",
  )
    ? "melsya"
    : getCurrentCallCenterBrand() === "birdie"
      ? "birdie"
      : "sanad";
  const modalOrgName =
    modalThemeBrand === "birdie"
      ? "بيردي 4G"
      : modalThemeBrand === "melsya"
        ? "ميلسيا"
        : "مؤسسة تطبيق سند";
  const modalLogo =
    modalThemeBrand === "birdie"
      ? "/Logos/Birdie.jpg"
      : modalThemeBrand === "melsya"
        ? "/Logos/Melsya.jpg"
        : "/Logos/Sanad.jpg";

  const inboundModalTitle = isLightInboundModal
    ? callDirection === "inbound"
      ? `مكالمة واردة — ${modalOrgName}`
      : `مكالمة صادرة — ${modalOrgName}`
    : callDirection === "outbound"
      ? "مكالمة صادرة"
      : "مكالمة واردة للدعم الفني";

  const inboundModalMotivation =
    "متسيبش الخير يضيع من إيدك.. مكالمة واحدة قد تغير حياة إنسان";

  const inboundDonorCallerLabel = language === "ar" ? "متبرع جديد" : "New Donor";

  const isRegistered = callStatus.includes("Registered");
  const shouldShowCallModal =
    isMounted &&
    (incomingCall || hasActiveSession || callState === "active") &&
    (!suppressCallModal || callDirection === "inbound");
  const incomingCallPortal = shouldShowCallModal
      ? createPortal(
          <div
            data-brand={modalThemeBrand}
            className={`fixed inset-0 z-[2147483647] flex items-start justify-center overflow-y-auto p-4 pt-6 backdrop-blur-xl sm:pt-8 ${
              isLightInboundModal ? "bg-slate-900/35" : "bg-black/85"
            }`}
          >
            <div
              className={`relative z-[2147483647] flex max-h-[92vh] w-full max-w-md flex-col rounded-3xl border-2 p-6 text-center shadow-2xl ${
                isLightInboundModal
                  ? "border-[var(--b-200)] bg-white text-slate-900 shadow-[0_28px_80px_rgba(15,23,42,0.18)]"
                  : "border-emerald-400 bg-slate-950 text-slate-100 shadow-[0_0_100px_rgba(16,185,129,0.55)]"
              }`}
            >
              <button
                type="button"
                onClick={dismissCallPopup}
                className={`absolute end-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-xl border transition ${
                  isLightInboundModal
                    ? "border-slate-200 bg-white text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                    : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-rose-300/35 hover:bg-rose-500/10 hover:text-rose-100"
                }`}
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
              <div
                className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border bg-white ${
                  isLightInboundModal
                    ? "border-[var(--b-200)] shadow-sm"
                    : "border-emerald-300/45 shadow-[0_0_28px_rgba(16,185,129,0.28)]"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={modalLogo}
                  alt={modalOrgName}
                  className="h-full w-full object-cover"
                />
              </div>
              <h3 className={`text-xl font-black ${isLightInboundModal ? "text-slate-900" : "text-white"}`}>
                {inboundModalTitle}
              </h3>
              {isLightInboundModal && callDirection === "inbound" ? (
                <p className="mt-3 px-1 text-sm font-bold leading-7 text-[var(--b-800)]">
                  {inboundModalMotivation}
                </p>
              ) : (
                <p
                  className={`mt-3 font-mono text-lg font-bold ${
                    isLightInboundModal ? "text-[var(--b-700)]" : "text-emerald-300"
                  }`}
                >
                  {callerInfo.name}
                </p>
              )}
              <p className={`mt-1 text-xs ${isLightInboundModal ? "text-slate-500" : "text-slate-400"}`}>
                {callDirection === "outbound" ? "الداخلي المطلوب:" : "المتصل:"}{" "}
                <span
                  className={
                    isLightInboundModal && callDirection === "inbound"
                      ? "font-bold text-slate-900"
                      : `font-mono ${isLightInboundModal ? "text-slate-900" : "text-white"}`
                  }
                >
                  {isLightInboundModal && callDirection === "inbound"
                    ? inboundDonorCallerLabel
                    : callerInfo.ext}
                </span>
              </p>
              <p
                className={`mt-5 rounded-2xl border px-3 py-2 text-sm font-bold ${
                  isLightInboundModal
                    ? "border-sky-200 bg-sky-50 text-sky-800"
                    : "border-cyan-300/20 bg-cyan-500/10 text-cyan-100"
                }`}
              >
                {callDirection === "outbound" && callState === "ringing"
                  ? "Dialing... waiting for the other side to answer"
                  : isConnectingCall
                    ? isLightInboundModal
                      ? "جاري ربط المكالمة..."
                      : "Connecting call..."
                    : callState === "active"
                      ? isLightInboundModal
                        ? "تم الاتصال"
                        : "Call connected"
                      : "اختر الإجراء الآن | Answer or Reject"}
              </p>
              {/* Diagnostics matter while connecting/ringing — hide them during an
                  active call so the mic/speaker/hangup controls fit the mobile screen.
                  In the desktop app (native softphone) these WebRTC probes never fire —
                  pjsua handles media outside the browser — so hide them entirely. */}
              {callState !== "active" && !getNativePhone() && (
                <div className="mt-4 grid grid-cols-1 gap-2 rounded-2xl border border-white/10 bg-slate-900/55 p-3 text-left">
                  {[
                    ["Microphone Permission Granted", mediaDiagnostics.microphonePermissionGranted],
                    ["Local Audio Track Attached", mediaDiagnostics.localAudioTrackAttached],
                    ["Local RTP Sending", mediaDiagnostics.localRtpSending],
                    ["Remote Audio Track Received", mediaDiagnostics.remoteAudioTrackReceived],
                    ["Remote Audio Playing", mediaDiagnostics.remoteAudioPlaying],
                  ].map(([label, active]) => (
                    <div key={String(label)} className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="text-slate-300">{label}</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono ${
                          active
                            ? "border-emerald-300/35 bg-emerald-500/15 text-emerald-200"
                            : "border-slate-600/60 bg-slate-950/50 text-slate-500"
                        }`}
                      >
                        {active ? "OK" : "WAIT"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {(showEnableAudioButton || needsAudioUnlock) && callState === "active" && (
                <button
                  type="button"
                  onClick={() => void handleEnableAudio()}
                  className={`mt-3 flex min-h-11 w-full items-center justify-center rounded-2xl border px-4 py-2 text-sm font-black transition ${
                    isLightInboundModal
                      ? "border-[var(--b-300)] bg-[var(--b-50)] text-[var(--b-800)] hover:bg-[var(--b-100)]"
                      : "border-cyan-300/50 bg-cyan-500/15 text-cyan-50 shadow-[0_0_22px_rgba(34,211,238,0.24)] hover:bg-cyan-500/25"
                  }`}
                >
                  {isLightInboundModal ? "تفعيل صوت العميل" : "Enable Call Audio"}
                </button>
              )}
              {callState === "active" && (
                <div className="mt-4 shrink-0 border-t border-slate-800 pt-4">
                  <div className="rounded-3xl border border-emerald-300/30 bg-emerald-500/10 px-4 py-5 shadow-[0_0_34px_rgba(16,185,129,0.18)]">
                    <p className="text-xs font-black uppercase tracking-[0.28em] text-emerald-200">
                      Live Call Timer
                    </p>
                    <p className="mt-3 font-mono text-5xl font-black text-white">
                      {formatCallDuration(callDuration)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleMic}
                    className={`mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-base font-black transition ${
                      isMicMuted
                        ? "border-amber-300/70 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30"
                        : isLightInboundModal
                          ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          : "border-white/15 bg-white/[0.06] text-slate-100 hover:bg-white/[0.12]"
                    }`}
                  >
                    {isMicMuted ? (
                      <>
                        <MicOff className="h-5 w-5" />
                        المايك مكتوم — اضغط للتشغيل
                      </>
                    ) : (
                      <>
                        <Mic className="h-5 w-5" />
                        كتم المايك
                      </>
                    )}
                  </button>
                  {speakerSupported && (
                    <button
                      type="button"
                      onClick={toggleSpeaker}
                      className={`mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-base font-black transition ${
                        isSpeakerOn
                          ? "border-sky-300/70 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30"
                          : isLightInboundModal
                            ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            : "border-white/15 bg-white/[0.06] text-slate-100 hover:bg-white/[0.12]"
                      }`}
                    >
                      {isSpeakerOn ? (
                        <>
                          <Volume2 className="h-5 w-5" />
                          السماعة الخارجية (مفعّلة)
                        </>
                      ) : (
                        <>
                          <Volume1 className="h-5 w-5" />
                          تشغيل السماعة الخارجية
                        </>
                      )}
                    </button>
                  )}
                  {modalThemeBrand !== "sanad" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleTransferToSupport()}
                        disabled={transferringCall}
                        className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-amber-300/70 bg-amber-500/20 px-4 py-3 text-base font-black text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-60"
                      >
                        {transferringCall ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : (
                          <PhoneForwarded className="h-5 w-5" />
                        )}
                        تحويل للدعم الفني
                      </button>
                      {transferMsg && (
                        <p className="mt-2 text-center text-sm font-bold text-emerald-200">{transferMsg}</p>
                      )}
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleHangup()}
                    className="mt-3 flex min-h-14 w-full items-center justify-center rounded-2xl border border-rose-300/60 bg-rose-600 px-4 py-3 text-base font-black text-white shadow-[0_0_30px_rgba(244,63,94,0.38)] transition hover:bg-rose-500"
                  >
                    <span className="inline-flex items-center justify-center gap-2">
                      <PhoneOff className="h-5 w-5" />
                      إنهاء المكالمة
                    </span>
                  </button>
                </div>
              )}
              {callDirection === "outbound" && callState === "ringing" && (
                <div className="mt-4 shrink-0 border-t border-slate-800 pt-4">
                  <div className="rounded-3xl border border-amber-300/30 bg-amber-500/10 px-4 py-5 shadow-[0_0_34px_rgba(251,191,36,0.16)]">
                    <p className="text-xs font-black uppercase tracking-[0.28em] text-amber-200">
                      Ringback tone active
                    </p>
                    <p className="mt-2 text-sm font-bold text-slate-200">
                      Calling {callerInfo.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleHangup()}
                    className="mt-4 flex min-h-14 w-full items-center justify-center rounded-2xl border border-rose-300/60 bg-rose-600 px-4 py-3 text-base font-black text-white shadow-[0_0_30px_rgba(244,63,94,0.38)] transition hover:bg-rose-500"
                  >
                    <span className="inline-flex items-center justify-center gap-2">
                      <PhoneOff className="h-5 w-5" />
                      إلغاء الاتصال
                    </span>
                  </button>
                </div>
              )}
              {isConnectingCall && callDirection === "inbound" && (
                <div className="mt-4 flex items-center justify-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isLightInboundModal ? "جاري فتح الخط للعميل..." : "Opening line for caller..."}
                </div>
              )}
              <div className={`${callState === "active" || callDirection === "outbound" || isConnectingCall ? "hidden" : "grid"} mt-4 shrink-0 grid-cols-2 gap-4 border-t border-slate-800 pt-4`}>
                <button
                  type="button"
                  onClick={() => void handleAnswer()}
                  className="flex min-h-14 items-center justify-center rounded-2xl border border-emerald-300/50 bg-emerald-600 px-4 py-3 text-base font-black text-white shadow-[0_0_26px_rgba(16,185,129,0.35)] transition hover:bg-emerald-500"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <PhoneCall className="h-5 w-5" />
                    رد 🟢
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleReject()}
                  className="flex min-h-14 items-center justify-center rounded-2xl border border-rose-300/50 bg-rose-600 px-4 py-3 text-base font-black text-white shadow-[0_0_26px_rgba(244,63,94,0.28)] transition hover:bg-rose-500"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <PhoneOff className="h-5 w-5" />
                    رفض 🔴
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  const noAudioBanner = noAudioWarning ? (
    <div className="fixed inset-x-0 top-0 z-[2147483000] flex items-center justify-center gap-2 bg-rose-600 px-4 py-2 text-center text-sm font-black text-white shadow-lg">
      🔇{" "}
      {language === "ar"
        ? "المكالمة متوصلة بس مفيش صوت — شغّل الـ VPN (ERP-SYS) عشان الصوت يعدّي"
        : "Call connected but no audio — turn on the VPN (ERP-SYS) so audio can pass"}
    </div>
  ) : null;

  if (!showPanel) {
    return (
      <>
        {noAudioBanner}
        {incomingCallPortal}
        <audio id="remoteAudio" ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      </>
    );
  }

  return (
    <div className="mt-4 rounded-3xl border border-emerald-300/25 bg-slate-950/55 p-4 backdrop-blur-xl">
      {noAudioBanner}
      {incomingCallPortal}
      <audio id="remoteAudio" ref={remoteAudioRef} autoPlay playsInline className="hidden" />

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
              onClick={() => void registerAgent(extension, { force: true })}
              disabled={isRegistering}
              className="rounded-xl border border-emerald-300/30 bg-emerald-500/10 p-2 text-emerald-100 transition hover:bg-emerald-500/20 disabled:opacity-50"
              title="Reconnect"
            >
              <RefreshCw className={`h-4 w-4 ${isRegistering ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {!isRegistered && !isRegistering && (
        <div className="mt-3 rounded-2xl border border-amber-300/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
          <p className="font-bold">
            {language === "ar"
              ? "⚠️ الخط غير متصل بالسنترال المحلي"
              : "⚠️ Line is not connected to the local PBX"}
          </p>
          <p className="mt-1 leading-5 text-amber-200/80">
            {language === "ar"
              ? "لو إنت بره الشركة: شغّل الـ VPN (بروفايل ERP-SYS) الأول، وبعدين اضغط زر إعادة الاتصال 🔄. جوه الشركة بيتصل مباشرة بدون VPN. (أول مرة: افتح رابط السنترال في تبويب واقبل الشهادة.)"
              : "If you are outside the office: connect the VPN (ERP-SYS profile) first, then press Reconnect 🔄. Inside the office it connects directly. (First time: open the PBX URL in a tab and accept the certificate.)"}
          </p>
        </div>
      )}

      {false && (incomingCall || hasActiveSession) && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xl">
          <div className="flex max-h-[92vh] w-full max-w-md flex-col rounded-3xl border-2 border-emerald-400 bg-slate-950/95 p-6 text-center text-slate-100 shadow-[0_0_80px_rgba(16,185,129,0.35)]">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-emerald-300/45 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.28)]">
              <PhoneCall className="h-8 w-8 animate-pulse" />
            </div>
            <h3 className="text-xl font-black text-white">
              مكالمة واردة للدعم الفني
            </h3>
            <p className="mt-3 font-mono text-lg font-bold text-emerald-300">
              {callerInfo.name}
            </p>
            <p className="mt-1 text-xs text-slate-400">
              الداخلي المتصل:{" "}
              <span className="font-mono text-white">{callerInfo.ext}</span>
            </p>
            <p className="mt-5 rounded-2xl border border-cyan-300/20 bg-cyan-500/10 px-3 py-2 text-sm font-bold text-cyan-100">
              اختر الإجراء الآن | Answer or Reject
            </p>
            <div className="mt-4 grid shrink-0 grid-cols-2 gap-4 border-t border-slate-800 pt-4">
              <button
                type="button"
                onClick={() => void handleAnswer()}
                className="flex min-h-14 items-center justify-center rounded-2xl border border-emerald-300/50 bg-emerald-600 px-4 py-3 text-base font-black text-white shadow-[0_0_26px_rgba(16,185,129,0.35)] transition hover:bg-emerald-500"
              >
                <span className="inline-flex items-center justify-center gap-2">
                  <PhoneCall className="h-5 w-5" />
                  رد 🟢
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleReject()}
                className="flex min-h-14 items-center justify-center rounded-2xl border border-rose-300/50 bg-rose-600 px-4 py-3 text-base font-black text-white shadow-[0_0_26px_rgba(244,63,94,0.28)] transition hover:bg-rose-500"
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
