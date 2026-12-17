"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Grid3x3, Loader2, Mic, MicOff, Phone, PhoneOff } from "lucide-react";

/**
 * The agent's phone, inside the Odoo workspace — Phase 4.
 *
 * It only ever ANSWERS. Outgoing calls are placed by the server
 * (/api/vault/call → AMI Originate), which rings this extension and then bridges
 * it to the customer. That is not a limitation, it is the point: the number is
 * resolved on the server and the browser is handed a ringing call, so the
 * plaintext never reaches the page at all — not in a variable, not in a network
 * response, not in a devtools panel.
 *
 * Credentials come from /api/vault/sip-credentials, which serves a session its
 * OWN extension only.
 */
type Phase = "idle" | "connecting" | "registered" | "ringing" | "in-call" | "failed";

type SipInvitation = {
  remoteIdentity?: { displayName?: string; uri?: { user?: string } };
  accept: (options?: unknown) => Promise<void>;
  reject: () => Promise<void>;
  bye?: () => Promise<void> | void;
  dispose?: () => Promise<void> | void;
  stateChange?: { addListener: (l: (state: string) => void) => void };
  sessionDescriptionHandler?: { peerConnection?: RTCPeerConnection };
};

export function OdooDialer() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [detail, setDetail] = useState("");
  const [caller, setCaller] = useState("");
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  // In-call DTMF keypad — for IVRs that ask to "press 1". Zoiper could send tones;
  // this softphone now sends RFC4733 digits over the live WebRTC audio sender (2026-12-17).
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [dtmfSent, setDtmfSent] = useState("");

  const uaRef = useRef<{ start: () => Promise<void>; stop: () => Promise<void> } | null>(null);
  const regRef = useRef<{ register: () => Promise<void>; unregister: () => Promise<void> } | null>(null);
  const callRef = useRef<SipInvitation | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  /** Attach the negotiated remote stream to the audio element. */
  const attachAudio = useCallback((invitation: SipInvitation) => {
    const pc = invitation.sessionDescriptionHandler?.peerConnection;
    if (!pc || !audioRef.current) return;
    const stream = new MediaStream();
    pc.getReceivers().forEach((r) => {
      if (r.track) stream.addTrack(r.track);
    });
    audioRef.current.srcObject = stream;
    void audioRef.current.play().catch(() => {});
  }, []);

  const endCall = useCallback(async () => {
    const call = callRef.current;
    callRef.current = null;
    setCaller("");
    setSeconds(0);
    setMuted(false);
    setKeypadOpen(false);
    setDtmfSent("");
    setPhase("registered");
    if (!call) return;
    try {
      await call.bye?.();
    } catch {
      /* already gone */
    }
    try {
      await call.dispose?.();
    } catch {
      /* already gone */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setPhase("connecting");
      setDetail("جارٍ الاتصال…");

      const res = await fetch("/api/vault/sip-credentials")
        .then((r) => r.json())
        .catch(() => null);
      if (cancelled) return;
      if (!res?.ok) {
        setPhase("failed");
        setDetail(res?.error || "تعذر قراءة بيانات التحويلة");
        return;
      }

      try {
        const SIP = await import("sip.js");
        if (cancelled) return;
        const uri = SIP.UserAgent.makeURI(`sip:${res.extension}@${res.domain}`);
        if (!uri) throw new Error("bad SIP uri");

        const ua = new SIP.UserAgent({
          uri,
          transportOptions: { server: res.websocket },
          authorizationUsername: res.extension,
          authorizationPassword: res.password,
          displayName: res.displayName,
          delegate: {
            onInvite: (invitation) => {
              const inv = invitation as unknown as SipInvitation;
              callRef.current = inv;
              // Until the dialplan rewrites it (phase 2), this is the real number.
              setCaller(
                inv.remoteIdentity?.displayName || inv.remoteIdentity?.uri?.user || "مكالمة واردة",
              );
              setPhase("ringing");
              inv.stateChange?.addListener((state) => {
                if (state === "Established") {
                  setPhase("in-call");
                  attachAudio(inv);
                }
                if (state === "Terminated") {
                  callRef.current = null;
                  setCaller("");
                  setSeconds(0);
                  setPhase("registered");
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

        const registerer = new SIP.Registerer(ua);
        uaRef.current = ua as unknown as typeof uaRef.current;
        regRef.current = registerer as unknown as typeof regRef.current;

        await ua.start();
        await registerer.register();
        if (cancelled) return;
        setPhase("registered");
        setDetail(`التحويلة ${res.extension} جاهزة`);
      } catch (err) {
        if (cancelled) return;
        setPhase("failed");
        setDetail(err instanceof Error ? err.message : "فشل تسجيل التحويلة");
      }
    })();

    return () => {
      cancelled = true;
      void regRef.current?.unregister().catch(() => {});
      void uaRef.current?.stop().catch(() => {});
    };
  }, [attachAudio]);

  // Call timer.
  useEffect(() => {
    if (phase !== "in-call") return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [phase]);

  const toggleMute = () => {
    const pc = callRef.current?.sessionDescriptionHandler?.peerConnection;
    if (!pc) return;
    const next = !muted;
    pc.getSenders().forEach((s) => {
      if (s.track?.kind === "audio") s.track.enabled = !next;
    });
    setMuted(next);
  };

  // Send a DTMF digit on the live call (RFC4733 telephone-event — same tone Zoiper sent).
  const sendDtmf = (digit: string) => {
    const pc = callRef.current?.sessionDescriptionHandler?.peerConnection;
    const sender = pc?.getSenders().find((s) => s.track?.kind === "audio");
    const dtmf = sender?.dtmf;
    if (!dtmf) return;
    try {
      dtmf.insertDTMF(digit, 200, 100);
      setDtmfSent((prev) => (prev + digit).slice(-20));
    } catch {
      /* the browser refused the tone; nothing else to do */
    }
  };

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

  const dot =
    phase === "registered" || phase === "in-call" || phase === "ringing"
      ? "bg-emerald-500"
      : phase === "failed"
        ? "bg-rose-500"
        : "bg-amber-400";

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
      <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-600">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        الهاتف
      </span>

      {phase === "connecting" && (
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {detail}
        </span>
      )}
      {(phase === "registered" || phase === "failed") && (
        <span className={`text-xs font-bold ${phase === "failed" ? "text-rose-600" : "text-slate-500"}`}>
          {detail}
        </span>
      )}

      {phase === "ringing" && (
        <>
          <span className="animate-pulse text-xs font-black text-emerald-700">
            مكالمة واردة — {caller}
          </span>
          <button
            type="button"
            onClick={() => {
              void callRef.current?.accept({
                sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } },
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-black text-white hover:bg-emerald-700"
          >
            <Phone className="h-3.5 w-3.5" />
            رد
          </button>
          <button
            type="button"
            onClick={() => {
              void callRef.current?.reject().catch(() => {});
              void endCall();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-black text-white hover:bg-rose-700"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            رفض
          </button>
        </>
      )}

      {phase === "in-call" && (
        <>
          <span className="text-xs font-black text-slate-700">
            {caller} — {mmss}
          </span>
          <button
            type="button"
            onClick={toggleMute}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-black ${
              muted
                ? "border-amber-300 bg-amber-50 text-amber-700"
                : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            {muted ? "مكتوم" : "كتم"}
          </button>
          <button
            type="button"
            onClick={() => setKeypadOpen((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-black ${
              keypadOpen
                ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                : "border-slate-200 bg-white text-slate-600"
            }`}
          >
            <Grid3x3 className="h-3.5 w-3.5" />
            لوحة الأرقام
          </button>
          <button
            type="button"
            onClick={() => void endCall()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-black text-white hover:bg-rose-700"
          >
            <PhoneOff className="h-3.5 w-3.5" />
            إنهاء
          </button>
          {keypadOpen && (
            <div className="mt-1 w-full border-t border-slate-100 pt-2">
              {dtmfSent && (
                <div className="mb-2 text-center font-mono text-sm font-black tracking-widest text-slate-700">
                  {dtmfSent}
                </div>
              )}
              <div className="mx-auto grid max-w-[220px] grid-cols-3 gap-1.5" dir="ltr">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => sendDtmf(d)}
                    className="rounded-lg border border-slate-200 bg-white py-2 text-base font-black text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 active:bg-indigo-100"
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <audio ref={audioRef} autoPlay />
    </div>
  );
}
