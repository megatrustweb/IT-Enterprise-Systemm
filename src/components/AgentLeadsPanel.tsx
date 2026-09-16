"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, PhoneCall, RefreshCw, RotateCcw, Target, Upload } from "lucide-react";

type QueueLead = {
  id: number;
  phone: string;
  name: string | null;
  status: "pending" | "retry" | "done";
  attempts: number;
};

type QueueCounts = { total: number; done: number; remaining: number };

type AgentLeadsPanelProps = {
  /** Kept for call-site compatibility; the queue is resolved from the session. */
  agentUsername?: string;
  onCall: (phone: string) => void;
  isCallDisabled?: boolean;
  language: "ar" | "en";
};

const copy = {
  ar: {
    title: "طابور الليدز بتاعك",
    subtitle: "ارفع أرقامك بشيت إكسل — اتصل، ولو رد وعدّت المكالمة ٥٠ ثانية بيتشال، ولو مردّش بينزل تحت للمحاولة تاني.",
    refresh: "تحديث",
    upload: "رفع Excel",
    uploading: "جاري الرفع…",
    empty: "مفيش ليدز في الطابور. ارفع شيت Excel علشان تبدأ.",
    failed: "تعذّر التحميل.",
    call: "اتصال",
    noPhone: "بدون رقم",
    total: "الكل",
    done: "خلص",
    remaining: "فاضل",
    retry: "إعادة محاولة",
    attempts: (n: number) => `محاولة ${n}`,
    uploadedOk: (n: number, t: number) => `تم رفع ${n} رقم جديد (من ${t}).`,
  },
  en: {
    title: "Your lead queue",
    subtitle: "Upload your numbers via Excel — call them; a 50s+ answered call clears it, a miss drops it to the bottom to retry.",
    refresh: "Refresh",
    upload: "Upload Excel",
    uploading: "Uploading…",
    empty: "No leads in the queue. Upload an Excel sheet to start.",
    failed: "Could not load.",
    call: "Call",
    noPhone: "No number",
    total: "Total",
    done: "Done",
    remaining: "Left",
    retry: "Retry",
    attempts: (n: number) => `attempt ${n}`,
    uploadedOk: (n: number, t: number) => `Uploaded ${n} new number(s) of ${t}.`,
  },
} as const;

export function AgentLeadsPanel({ onCall, isCallDisabled, language }: AgentLeadsPanelProps) {
  const t = copy[language];
  const [leads, setLeads] = useState<QueueLead[]>([]);
  const [counts, setCounts] = useState<QueueCounts>({ total: 0, done: 0, remaining: 0 });
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  const fetchQueue = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const res = await fetch("/api/crm/leads/queue", { cache: "no-store" });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || t.failed);
      setLeads(Array.isArray(j.leads) ? j.leads : []);
      setCounts(j.counts || { total: 0, done: 0, remaining: 0 });
    } catch (e) {
      setError(e instanceof Error ? e.message : t.failed);
      setLeads([]);
    } finally {
      setIsLoading(false);
    }
  }, [t.failed]);

  useEffect(() => {
    void fetchQueue();
  }, [fetchQueue]);

  // When a call finishes, tell the queue how it went, then refresh so a completed
  // lead disappears and a missed one drops to the bottom.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ phone: string; answered: boolean; talkSeconds: number }>).detail;
      if (!detail?.phone) return;
      void (async () => {
        try {
          await fetch("/api/crm/leads/queue/outcome", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(detail),
          });
        } catch {
          /* ignore */
        }
        await fetchQueue();
      })();
    };
    window.addEventListener("ops:call-outcome", handler);
    return () => window.removeEventListener("ops:call-outcome", handler);
  }, [fetchQueue]);

  async function handleUpload(file: File) {
    setUploading(true);
    setUploadMsg("");
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/crm/leads/queue/import", { method: "POST", body: form });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error || t.failed);
      setUploadMsg(t.uploadedOk(j.inserted ?? 0, j.total ?? 0));
      await fetchQueue();
    } catch (e) {
      setError(e instanceof Error ? e.message : t.failed);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      window.setTimeout(() => setUploadMsg(""), 8000);
    }
  }

  const Counter = ({ label, value, tone }: { label: string; value: number; tone: string }) => (
    <div className={`flex flex-1 flex-col items-center rounded-xl border px-2 py-2 ${tone}`}>
      <span className="text-lg font-black leading-none">{value}</span>
      <span className="mt-1 text-[10px] font-bold uppercase tracking-wide opacity-80">{label}</span>
    </div>
  );

  return (
    <div>
      {/* Counter band */}
      <div className="mb-3 flex items-stretch gap-2">
        <Counter label={t.total} value={counts.total} tone="border-slate-200 bg-slate-50 text-slate-700" />
        <Counter label={t.done} value={counts.done} tone="border-emerald-200 bg-emerald-50 text-emerald-700" />
        <Counter label={t.remaining} value={counts.remaining} tone="border-[var(--b-200)] bg-[var(--b-50)] text-[var(--b-800)]" />
      </div>

      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-black text-[var(--b-800)]">{t.title}</p>
          <p className="text-xs leading-5 text-slate-500">{t.subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="mobile-touch inline-flex items-center gap-2 rounded-xl bg-[var(--b-600)] px-3 py-2 text-xs font-black text-white transition hover:bg-[var(--b-700)] disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading ? t.uploading : t.upload}
          </button>
          <button
            type="button"
            onClick={() => void fetchQueue()}
            disabled={isLoading}
            className="mobile-touch inline-flex items-center gap-2 rounded-xl border border-[var(--b-200)] bg-[var(--b-50)] px-3 py-2 text-xs font-bold text-[var(--b-700)] transition hover:bg-[var(--b-100)] disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {uploadMsg && (
        <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800">
          {uploadMsg}
        </div>
      )}
      {error && (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          {error}
        </div>
      )}

      {isLoading && leads.length === 0 && (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white p-7 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> …
        </div>
      )}

      {!isLoading && leads.length === 0 && !error && (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-7 text-center text-sm text-slate-500">
          {t.empty}
        </div>
      )}

      <div className="space-y-2">
        {leads.map((lead) => {
          const isRetry = lead.status === "retry";
          return (
            <div
              key={lead.id}
              className={`flex max-w-full items-center justify-between gap-3 rounded-xl border p-3 shadow-sm transition hover:shadow-md sm:rounded-2xl sm:p-4 ${
                isRetry ? "border-amber-200 bg-amber-50/60" : "border-slate-200 bg-white hover:border-[var(--b-200)]"
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  {isRetry ? (
                    <RotateCcw className="h-4 w-4 shrink-0 text-amber-600" />
                  ) : (
                    <Target className="h-4 w-4 shrink-0 text-[var(--b-600)]" />
                  )}
                  <span className="truncate text-sm font-black text-slate-800">{lead.name || "—"}</span>
                  {isRetry && (
                    <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-800">
                      {t.retry}
                      {lead.attempts > 0 ? ` · ${t.attempts(lead.attempts)}` : ""}
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs">
                  <span className="font-mono font-bold text-slate-700" dir="ltr">
                    {lead.phone || t.noPhone}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => lead.phone && onCall(lead.phone)}
                disabled={!lead.phone || isCallDisabled}
                className="mobile-touch inline-flex shrink-0 items-center gap-2 rounded-xl border border-[var(--b-300)] bg-[var(--b-600)] px-4 py-2.5 text-sm font-black text-white transition active:scale-[0.98] hover:bg-[var(--b-700)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <PhoneCall className="h-4 w-4" />
                {t.call}
              </button>
            </div>
          );
        })}
      </div>

      {counts.total > 0 && counts.remaining === 0 && (
        <div className="mt-3 flex items-center justify-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-center text-sm font-black text-emerald-800">
          <CheckCircle2 className="h-5 w-5" />
          {language === "ar" ? "خلّصت كل الليدز 🎉" : "All leads cleared 🎉"}
        </div>
      )}
    </div>
  );
}
