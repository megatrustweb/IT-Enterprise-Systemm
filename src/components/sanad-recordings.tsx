"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, PhoneOutgoing, PhoneIncoming, RefreshCw } from "lucide-react";

type Recording = {
  file: string; dateDir: string; number: string; time: string; direction: string; sizeKB: number;
};

function todayISO(): string {
  // Local date as YYYY-MM-DD without pulling in a date lib.
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function SanadRecordings() {
  const [date, setDate] = useState(todayISO());
  const [recs, setRecs] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState<string>("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/sanad/recordings?date=${date}`, { cache: "no-store" });
      const j = await res.json();
      setRecs(j.ok ? (j.recordings as Recording[]) : []);
    } catch { setRecs([]); } finally { setLoading(false); }
  }, [date]);

  useEffect(() => { void load(); }, [load]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" dir="rtl">
      <div className="mb-3 flex items-center gap-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm" />
        <button onClick={() => void load()} disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-60">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} تحديث
        </button>
        <span className="text-xs text-slate-400">{recs.length} تسجيلة</span>
      </div>

      {!loading && recs.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-400">لا توجد تسجيلات في هذا اليوم</p>
      )}

      <div className="space-y-2">
        {recs.map((r) => {
          const inbound = r.direction === "in";
          const isOpen = playing === r.file;
          return (
            <div key={r.file} className="rounded-xl border border-slate-100 bg-slate-50/60 p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {inbound ? <PhoneIncoming className="h-4 w-4 text-sky-600" /> : <PhoneOutgoing className="h-4 w-4 text-emerald-600" />}
                  <span className="font-bold text-slate-700" dir="ltr">{r.number}</span>
                  <span className="text-xs text-slate-400">{r.time} · {r.sizeKB}KB</span>
                </div>
                <button onClick={() => setPlaying(isOpen ? "" : r.file)}
                  className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-700">
                  {isOpen ? "إغلاق" : "تشغيل ▶"}
                </button>
              </div>
              {isOpen && (
                <audio
                  className="mt-2 w-full"
                  controls
                  autoPlay
                  preload="none"
                  src={`/api/sanad/recordings/audio?dateDir=${encodeURIComponent(r.dateDir)}&file=${encodeURIComponent(r.file)}`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
