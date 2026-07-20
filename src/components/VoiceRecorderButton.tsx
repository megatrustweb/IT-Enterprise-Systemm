"use client";

import { useRef, useState } from "react";
import { Loader2, Mic, Send, Trash2 } from "lucide-react";

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.includes(",") ? result.split(",")[1] : result);
    };
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

function pickMime(): string {
  const candidates = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(c)) return c;
  }
  return "";
}

function fmt(sec: number) {
  const m = Math.floor(sec / 60).toString().padStart(2, "0");
  const s = (sec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

/** Record a voice note and hand the base64 to the parent to send as a WhatsApp PTT. */
export function VoiceRecorderButton({
  onRecorded,
  disabled,
  isAr = true,
}: {
  onRecorded: (base64: string, mime: string) => Promise<void> | void;
  disabled?: boolean;
  isAr?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);

  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cancelledRef = useRef(false);
  const mimeRef = useRef("");

  const clearTimer = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  async function start() {
    if (disabled || busy || recording) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      cancelledRef.current = false;
      const mime = pickMime();
      mimeRef.current = mime || "audio/webm";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        clearTimer();
        setRecording(false);
        const cancelled = cancelledRef.current;
        setSeconds(0);
        if (cancelled) return;
        const blob = new Blob(chunksRef.current, { type: mimeRef.current });
        if (blob.size < 800) return; // too short / empty
        setBusy(true);
        try {
          const base64 = await blobToBase64(blob);
          await onRecorded(base64, mimeRef.current || "audio/ogg");
        } finally {
          setBusy(false);
        }
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s >= 300) stop(false); // auto-stop at 5 min
          return s + 1;
        });
      }, 1000);
    } catch {
      // mic permission denied / unavailable
    }
  }

  function stop(cancel: boolean) {
    if (!recording) return;
    cancelledRef.current = cancel;
    try {
      recRef.current?.stop();
    } catch {
      /* ignore */
    }
  }

  if (busy) {
    return (
      <div className="inline-flex h-9 items-center gap-2 px-2 text-xs font-bold text-violet-600">
        <Loader2 className="h-4 w-4 animate-spin" />
        {isAr ? "جارٍ الإرسال..." : "Sending..."}
      </div>
    );
  }

  if (recording) {
    return (
      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => stop(true)}
          title={isAr ? "إلغاء" : "Cancel"}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
        >
          <Trash2 className="h-4 w-4" />
        </button>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1.5 text-xs font-black text-rose-600">
          <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
          {fmt(seconds)}
        </span>
        <button
          type="button"
          onClick={() => stop(false)}
          title={isAr ? "إرسال الصوت" : "Send voice"}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-violet-600 text-white transition hover:bg-violet-700"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      disabled={disabled}
      title={isAr ? "تسجيل رسالة صوتية" : "Record a voice message"}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white hover:text-violet-600 disabled:opacity-30"
    >
      <Mic className="h-4.5 w-4.5" />
    </button>
  );
}
