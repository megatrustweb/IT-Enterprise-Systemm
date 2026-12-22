"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RefreshCw, Plus, QrCode, X, CheckCircle2, Smartphone, ShieldCheck, Upload } from "lucide-react";

/**
 * Moderation WhatsApp Lines (Reem Youssif / Dr. Nessren).
 *
 * Shows each moderation agent with six line slots. A slot can be provisioned (its
 * Evolution instance is created and the line added to routing) and then linked by
 * scanning the QR from the number's phone. On link the number pulls its history and
 * starts the Melsya-style warm-up. Everything is additive — the lines already given
 * to moderation are untouched; these are extra. All reads/writes go through
 * /api/whatsapp/moderation-lines (gated to the two managers).
 */

const SLOT_COLORS = ["#f59e0b", "#14b8a6", "#6366f1", "#ec4899", "#22c55e", "#0ea5e9"];

type Slot = {
  key: string;
  slot: number;
  provisioned: boolean;
  label: string | null;
  color: string | null;
  state: "open" | "connecting" | "close" | "missing" | "unknown";
  connected: boolean;
  number: string | null;
  warmupDay: number;
  warmupCap: number | null;
};
type AgentLines = { username: string; displayName: string; active: boolean; slots: Slot[] };
type Board = { ok: boolean; configured: boolean; slotsPerAgent: number; agents: AgentLines[]; message?: string };

type LinkState = {
  ok: boolean;
  key: string;
  phase: "connecting" | "connected" | "no_code";
  qr: string | null;
  pairingCode: string | null;
  number: string | null;
  message?: string;
};

function stateBadge(slot: Slot): { text: string; cls: string } {
  if (!slot.provisioned) return { text: "لم يُجهَّز", cls: "border-slate-600 bg-slate-700/40 text-slate-300" };
  if (slot.connected) return { text: "متصل", cls: "border-emerald-500/60 bg-emerald-500/15 text-emerald-200" };
  if (slot.state === "connecting") return { text: "بيربط…", cls: "border-amber-500/60 bg-amber-500/15 text-amber-200" };
  return { text: "غير متصل", cls: "border-rose-500/60 bg-rose-500/15 text-rose-200" };
}

export function ModerationLinesManager() {
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [linking, setLinking] = useState<{ key: string; label: string } | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/whatsapp/moderation-lines", { cache: "no-store" });
      if (res.status === 403) {
        setError("الصفحة دي لريم يوسف ودكتورة نسرين بس.");
        setBoard(null);
        return;
      }
      const data = (await res.json()) as Board;
      if (!data.ok) {
        setError(data.message || "تعذّر تحميل الخطوط.");
        setBoard(null);
        return;
      }
      setBoard(data);
    } catch {
      setError("تعذّر الاتصال بالسيرفر.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const provision = useCallback(
    async (username: string, slot: number) => {
      const key = `${username}:${slot}`;
      setBusyKey(key);
      try {
        const res = await fetch("/api/whatsapp/moderation-lines", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, slot, color: SLOT_COLORS[(slot - 1) % SLOT_COLORS.length] }),
        });
        const data = (await res.json()) as { ok: boolean; message?: string };
        if (!data.ok) setError(data.message || "تعذّر تجهيز الخط.");
        await load();
      } catch {
        setError("تعذّر تجهيز الخط.");
      } finally {
        setBusyKey(null);
      }
    },
    [load],
  );

  const provisionedCount = board?.agents.reduce((n, a) => n + a.slots.filter((s) => s.provisioned).length, 0) ?? 0;
  const connectedCount = board?.agents.reduce((n, a) => n + a.slots.filter((s) => s.connected).length, 0) ?? 0;
  const totalSlots = (board?.agents.length ?? 0) * (board?.slotsPerAgent ?? 0);

  return (
    <div dir="rtl" className="mx-auto w-full max-w-6xl px-4 py-6 text-slate-100">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-medium text-white">خطوط واتساب المودريشن</h1>
          <p className="mt-1 text-sm text-slate-300">
            ٦ خطوط لكل إيجنت — تُجهَّز وتُربط بالتدريج. الخطوط الحالية للمودريشن متتشلش، دي إضافة فوقها.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-600 bg-slate-800/60 px-3 py-2 text-sm text-slate-200 transition hover:bg-slate-700"
        >
          <RefreshCw className="h-4 w-4" />
          تحديث
        </button>
      </header>

      {board && (
        <div className="mb-6 grid grid-cols-3 gap-3">
          <Stat label="إجمالي الخطوط" value={String(totalSlots)} />
          <Stat label="مُجهَّزة" value={`${provisionedCount} / ${totalSlots}`} />
          <Stat label="متصلة" value={`${connectedCount} / ${totalSlots}`} />
        </div>
      )}

      {board && !board.configured && (
        <p className="mb-4 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Evolution مش متظبط على السيرفر — التجهيز والربط مش هيشتغلوا لحد ما يتظبط.
        </p>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2 py-16 text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin" />
          بيحمّل…
        </div>
      )}

      {error && !loading && (
        <p className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</p>
      )}

      {!loading && board && board.agents.length === 0 && (
        <p className="rounded-lg border border-slate-600 bg-slate-800/40 px-4 py-6 text-center text-sm text-slate-300">
          مفيش إيجنتس مودريشن متسجّلين لسه.
        </p>
      )}

      <div className="space-y-6">
        {board?.agents.map((agent) => (
          <section key={agent.username} className="rounded-xl border border-slate-700 bg-slate-900/50 p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-medium text-white">{agent.displayName}</h2>
              <span className="text-xs text-slate-400">{agent.username}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {agent.slots.map((slot) => {
                const badge = stateBadge(slot);
                const busy = busyKey === `${agent.username}:${slot.slot}`;
                return (
                  <div
                    key={slot.key}
                    className="rounded-lg border border-slate-700 bg-slate-800/50 p-3"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-3 w-3 rounded-full border border-white/20"
                          style={{ background: slot.color || SLOT_COLORS[(slot.slot - 1) % SLOT_COLORS.length] }}
                        />
                        <span className="text-sm text-slate-100">{slot.label || `خط ${slot.slot}`}</span>
                      </div>
                      <span className={`rounded-full border px-2 py-[4px] text-[11px] ${badge.cls}`}>{badge.text}</span>
                    </div>

                    {slot.number && <p className="mb-2 text-xs text-slate-300" dir="ltr">{slot.number}</p>}

                    {slot.provisioned && slot.warmupDay > 0 && (
                      <p className="mb-2 flex items-center gap-1 text-[11px] text-slate-400">
                        <ShieldCheck className="h-3 w-3" />
                        حماية: يوم {slot.warmupDay} — حد اليوم {slot.warmupCap ?? "—"}
                      </p>
                    )}

                    {slot.provisioned && <BackupButton lineKey={slot.key} />}

                    <div className="mt-2 flex items-center gap-2">
                      {!slot.provisioned ? (
                        <button
                          type="button"
                          disabled={busy || !board.configured}
                          onClick={() => void provision(agent.username, slot.slot)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-indigo-500/60 bg-indigo-500/15 px-3 py-2 text-xs text-indigo-100 transition hover:bg-indigo-500/25 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                          تجهيز الخط
                        </button>
                      ) : slot.connected ? (
                        <span className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          متصل وشغّال
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!board.configured}
                          onClick={() => setLinking({ key: slot.key, label: slot.label || `خط ${slot.slot}` })}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-teal-500/60 bg-teal-500/15 px-3 py-2 text-xs text-teal-100 transition hover:bg-teal-500/25 disabled:opacity-50"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          ربط بالـ QR
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      {linking && (
        <LinkDialog
          lineKey={linking.key}
          label={linking.label}
          onClose={() => {
            setLinking(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

function BackupButton({ lineKey }: { lineKey: string }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onFile = useCallback(
    async (file: File) => {
      setBusy(true);
      setStatus("بيقرأ الملف…");
      try {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setStatus("الملف مش JSON صالح");
          setBusy(false);
          return;
        }
        const rows: unknown[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray((parsed as { messages?: unknown[] })?.messages)
            ? (parsed as { messages: unknown[] }).messages
            : [];
        if (!rows.length) {
          setStatus("مفيش رسايل في الملف");
          setBusy(false);
          return;
        }
        const CHUNK = 500;
        let stored = 0;
        for (let i = 0; i < rows.length; i += CHUNK) {
          const batch = rows.slice(i, i + CHUNK);
          setStatus(`بيرفع ${Math.min(i + CHUNK, rows.length)} / ${rows.length}…`);
          const res = await fetch("/api/whatsapp/moderation-lines/backup", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ line: lineKey, messages: batch }),
          });
          const data = (await res.json()) as { ok: boolean; stored?: number; message?: string };
          if (!data.ok) {
            setStatus(data.message || "فشل الرفع");
            setBusy(false);
            return;
          }
          stored += data.stored || 0;
        }
        setStatus(`تم — اتخزّن ${stored} رسالة`);
      } catch {
        setStatus("فشل الرفع");
      } finally {
        setBusy(false);
      }
    },
    [lineKey],
  );

  return (
    <div className="mt-2">
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onFile(f);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-600 bg-slate-800/50 px-3 py-1.5 text-[11px] text-slate-300 transition hover:bg-slate-700 disabled:opacity-50"
      >
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
        رفع باك أب كامل (.json)
      </button>
      {status && <p className="mt-1 text-center text-[10px] text-slate-400">{status}</p>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-700 bg-slate-800/50 px-4 py-3 text-center">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-medium text-white">{value}</p>
    </div>
  );
}

function LinkDialog({ lineKey, label, onClose }: { lineKey: string; label: string; onClose: () => void }) {
  const [state, setState] = useState<LinkState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/whatsapp/moderation-lines/qr?line=${encodeURIComponent(lineKey)}`, { cache: "no-store" });
        const data = (await res.json()) as LinkState;
        if (!alive) return;
        if (!data.ok) {
          setError(data.message || "تعذّر طلب كود الربط.");
        } else {
          setState(data);
          setError(null);
          if (data.phase === "connected") return; // stop polling once linked
        }
      } catch {
        if (alive) setError("تعذّر الاتصال بالسيرفر.");
      }
      if (alive) timer.current = setTimeout(poll, 3500);
    };
    void poll();
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [lineKey]);

  const connected = state?.phase === "connected";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" dir="rtl">
      <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-medium text-white">ربط {label}</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white">
            <X className="h-5 w-5" />
          </button>
        </div>

        {connected ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-400" />
            <p className="text-sm text-emerald-200">اتربط بنجاح — الحماية بدأت والباك أب بيتسحب.</p>
            {state?.number && <p className="text-xs text-slate-300" dir="ltr">{state.number}</p>}
          </div>
        ) : error ? (
          <p className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-3 text-center text-sm text-rose-200">{error}</p>
        ) : state?.qr ? (
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={state.qr} alt="QR" className="h-56 w-56 rounded-lg bg-white p-2" />
            <p className="flex items-center gap-1 text-xs text-slate-300">
              <Smartphone className="h-3.5 w-3.5" />
              من موبايل الخط: واتساب ← الأجهزة المرتبطة ← ربط جهاز، وامسحي الكود.
            </p>
            {state.pairingCode && (
              <p className="text-xs text-slate-400">
                أو كود الربط: <span dir="ltr" className="font-medium text-slate-100">{state.pairingCode}</span>
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 py-10 text-slate-300">
            <Loader2 className="h-5 w-5 animate-spin" />
            بيجهّز الكود…
          </div>
        )}

        <div className="mt-5 flex items-center justify-center">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-600 bg-slate-800 px-5 py-2 text-sm text-slate-200 transition hover:bg-slate-700"
          >
            {connected ? "تمام" : "إغلاق"}
          </button>
        </div>
      </div>
    </div>
  );
}
