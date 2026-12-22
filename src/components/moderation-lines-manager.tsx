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
 *
 * Theming follows whatsapp-lines-board.tsx: neutral (white/slate) + violet classes
 * for chrome, which `.mc-redesign` remaps to the warm amber palette; semantic colours
 * (emerald / amber / rose) only as light tints, dots and rings. The page is rendered
 * inside `.mc-redesign[data-mc-theme="light"]`.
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
  if (!slot.provisioned) return { text: "لم يُجهَّز", cls: "bg-slate-100 text-slate-600 ring-slate-200" };
  if (slot.connected) return { text: "متصل", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" };
  if (slot.state === "connecting") return { text: "بيربط…", cls: "bg-amber-50 text-amber-700 ring-amber-200" };
  return { text: "غير متصل", cls: "bg-rose-50 text-rose-700 ring-rose-200" };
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
    <div dir="rtl" className="mx-auto w-full max-w-6xl space-y-6 text-slate-800">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-800">خطوط واتساب المودريشن</h1>
          <p className="mt-1 text-sm text-slate-500">
            ٦ خطوط لكل إيجنت — تُجهَّز وتُربط بالتدريج. الخطوط الحالية للمودريشن متتشلش، دي إضافة فوقها.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 ring-violet-300 transition hover:bg-slate-50 focus:outline-none focus:ring-2"
        >
          <RefreshCw className="h-4 w-4 text-violet-600" />
          تحديث
        </button>
      </header>

      {board && (
        <div className="grid grid-cols-3 gap-3">
          <Stat label="إجمالي الخطوط" value={String(totalSlots)} />
          <Stat label="مُجهَّزة" value={`${provisionedCount} / ${totalSlots}`} />
          <Stat label="متصلة" value={`${connectedCount} / ${totalSlots}`} />
        </div>
      )}

      {board && !board.configured && (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-slate-700 ring-1 ring-amber-200">
          Evolution مش متظبط على السيرفر — التجهيز والربط مش هيشتغلوا لحد ما يتظبط.
        </p>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2 py-16 text-slate-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          بيحمّل…
        </div>
      )}

      {error && !loading && (
        <p className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-slate-800 ring-1 ring-rose-200">{error}</p>
      )}

      {!loading && board && board.agents.length === 0 && (
        <p className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
          مفيش إيجنتس مودريشن متسجّلين لسه.
        </p>
      )}

      <div className="space-y-6">
        {board?.agents.map((agent) => (
          <section key={agent.username} className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-800">{agent.displayName}</h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">{agent.username}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {agent.slots.map((slot) => {
                const badge = stateBadge(slot);
                const busy = busyKey === `${agent.username}:${slot.slot}`;
                return (
                  <div
                    key={slot.key}
                    className="rounded-2xl bg-slate-50 p-3 ring-1 ring-slate-200"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-3 w-3 rounded-full ring-1 ring-black/10"
                          style={{ background: slot.color || SLOT_COLORS[(slot.slot - 1) % SLOT_COLORS.length] }}
                        />
                        <span className="text-sm font-semibold text-slate-800">{slot.label || `خط ${slot.slot}`}</span>
                      </div>
                      <span className={`rounded-full px-2 py-[4px] text-[11px] font-semibold ring-1 ${badge.cls}`}>{badge.text}</span>
                    </div>

                    {slot.number && <p className="mb-2 text-xs text-slate-500" dir="ltr">{slot.number}</p>}

                    {slot.provisioned && slot.warmupDay > 0 && (
                      <p className="mb-2 flex items-center gap-1 text-[11px] text-slate-500">
                        <ShieldCheck className="h-3 w-3 text-violet-600" />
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
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white ring-violet-300 transition hover:bg-violet-700 focus:outline-none focus:ring-2 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                          تجهيز الخط
                        </button>
                      ) : slot.connected ? (
                        <span className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          متصل وشغّال
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={!board.configured}
                          onClick={() => setLinking({ key: slot.key, label: slot.label || `خط ${slot.slot}` })}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-violet-600 px-3 py-2 text-xs font-semibold text-white ring-violet-300 transition hover:bg-violet-700 focus:outline-none focus:ring-2 disabled:opacity-50"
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
  const cryptRef = useRef<HTMLInputElement | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cryptOpen, setCryptOpen] = useState(false);
  const [cryptFile, setCryptFile] = useState<File | null>(null);
  const [cryptKey, setCryptKey] = useState("");

  // Server-side .crypt15 import: upload the raw file in chunks (to beat the body
  // cap), then finalize with the key — the server decrypts + parses + loads it.
  const onCrypt15 = useCallback(async () => {
    if (!cryptFile) {
      setStatus("اختار ملف .crypt15 الأول");
      return;
    }
    if (cryptKey.replace(/[^0-9a-fA-F]/g, "").length !== 64) {
      setStatus("المفتاح لازم 64 خانة (hex)");
      return;
    }
    setBusy(true);
    try {
      setStatus("بيبدأ الرفع…");
      const initRes = await fetch("/api/whatsapp/moderation-lines/backup-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ line: lineKey, action: "init" }),
      });
      const init = (await initRes.json()) as { ok: boolean; uploadId?: string; message?: string };
      if (!init.ok || !init.uploadId) {
        setStatus(init.message || "فشل بدء الرفع");
        setBusy(false);
        return;
      }
      const uploadId = init.uploadId;
      const buf = new Uint8Array(await cryptFile.arrayBuffer());
      const CHUNK = 4 * 1024 * 1024; // 4 MB raw per request (base64 stays under the cap)
      for (let off = 0; off < buf.length; off += CHUNK) {
        const slice = buf.subarray(off, off + CHUNK);
        let bin = "";
        for (let i = 0; i < slice.length; i++) bin += String.fromCharCode(slice[i]);
        const dataB64 = btoa(bin);
        setStatus(`بيرفع ${Math.min(off + CHUNK, buf.length)} / ${buf.length} بايت…`);
        const cRes = await fetch("/api/whatsapp/moderation-lines/backup-file", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "chunk", uploadId, dataB64 }),
        });
        const c = (await cRes.json()) as { ok: boolean; message?: string };
        if (!c.ok) {
          setStatus(c.message || "فشل رفع جزء من الملف");
          setBusy(false);
          return;
        }
      }
      setStatus("بيفك التشفير ويحمّل الرسايل…");
      const finRes = await fetch("/api/whatsapp/moderation-lines/backup-file", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ line: lineKey, action: "finalize", uploadId, key: cryptKey }),
      });
      const fin = (await finRes.json()) as { ok: boolean; stored?: number; conversations?: number; total?: number; message?: string };
      if (!fin.ok) {
        setStatus(fin.message || "فشل فك التشفير");
        setBusy(false);
        return;
      }
      setStatus(`تم — اتخزّن ${fin.stored ?? 0} رسالة على ${fin.conversations ?? 0} محادثة`);
      setCryptOpen(false);
      setCryptFile(null);
      setCryptKey("");
    } catch {
      setStatus("فشل رفع ملف crypt15");
    } finally {
      setBusy(false);
    }
  }, [cryptFile, cryptKey, lineKey]);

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
      <input
        ref={cryptRef}
        type="file"
        accept=".crypt15"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            setCryptFile(f);
            setStatus(null);
          }
          e.target.value = "";
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 ring-violet-300 transition hover:bg-slate-50 focus:outline-none focus:ring-2 disabled:opacity-50"
      >
        {busy && !cryptOpen ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3 text-violet-600" />}
        رفع باك أب كامل (.json)
      </button>

      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setCryptOpen((v) => !v);
          setStatus(null);
        }}
        className="mt-1.5 inline-flex w-full items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 ring-violet-300 transition hover:bg-slate-50 focus:outline-none focus:ring-2 disabled:opacity-50"
      >
        <ShieldCheck className="h-3 w-3 text-violet-600" />
        رفع ملف ‎.crypt15‎ بالمفتاح
      </button>

      {cryptOpen && (
        <div className="mt-1.5 space-y-1.5 rounded-2xl bg-white p-2 ring-1 ring-slate-200">
          <button
            type="button"
            disabled={busy}
            onClick={() => cryptRef.current?.click()}
            className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[10px] font-semibold text-slate-700 ring-violet-300 transition hover:bg-slate-100 focus:outline-none focus:ring-2 disabled:opacity-50"
          >
            {cryptFile ? `✓ ${cryptFile.name}` : "اختار ملف .crypt15"}
          </button>
          <input
            type="password"
            dir="ltr"
            value={cryptKey}
            disabled={busy}
            onChange={(e) => setCryptKey(e.target.value)}
            placeholder="مفتاح الباك أب (64 خانة)"
            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-center text-[10px] text-slate-800 placeholder:text-slate-400 ring-violet-300 focus:outline-none focus:ring-2"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void onCrypt15()}
            className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-violet-600 px-2 py-1.5 text-[10px] font-semibold text-white ring-violet-300 transition hover:bg-violet-700 focus:outline-none focus:ring-2 disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
            فك وتحميل
          </button>
        </div>
      )}

      {status && <p className="mt-1 text-center text-[10px] text-slate-500">{status}</p>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-center shadow-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-800">{value}</p>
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
    <div className="mc-redesign fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" data-mc-theme="light" dir="rtl">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-5 text-slate-800 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-800">ربط {label}</h3>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-500 ring-violet-300 transition hover:bg-slate-100 focus:outline-none focus:ring-2">
            <X className="h-5 w-5" />
          </button>
        </div>

        {connected ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-500" />
            <p className="text-sm font-semibold text-emerald-700">اتربط بنجاح — الحماية بدأت والباك أب بيتسحب.</p>
            {state?.number && <p className="text-xs text-slate-500" dir="ltr">{state.number}</p>}
          </div>
        ) : error ? (
          <p className="rounded-2xl bg-rose-50 px-4 py-3 text-center text-sm text-slate-800 ring-1 ring-rose-200">{error}</p>
        ) : state?.qr ? (
          <div className="flex flex-col items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={state.qr} alt="QR" className="h-56 w-56 rounded-2xl bg-white p-2 ring-1 ring-slate-200" />
            <p className="flex items-center gap-1 text-xs text-slate-600">
              <Smartphone className="h-3.5 w-3.5 text-violet-600" />
              من موبايل الخط: واتساب ← الأجهزة المرتبطة ← ربط جهاز، وامسحي الكود.
            </p>
            {state.pairingCode && (
              <p className="text-xs text-slate-500">
                أو كود الربط: <span dir="ltr" className="font-semibold text-slate-800">{state.pairingCode}</span>
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin" />
            بيجهّز الكود…
          </div>
        )}

        <div className="mt-5 flex items-center justify-center">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-violet-600 px-5 py-2 text-sm font-semibold text-white ring-violet-300 transition hover:bg-violet-700 focus:outline-none focus:ring-2"
          >
            {connected ? "تمام" : "إغلاق"}
          </button>
        </div>
      </div>
    </div>
  );
}
