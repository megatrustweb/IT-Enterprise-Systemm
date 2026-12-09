"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Download, Loader2, RefreshCw } from "lucide-react";
import { STATUS, GhostButton, inputCls, cairoTime, trSystemText, useSupportT, type CaseStatus } from "@/components/support/support-ui";

type Row = { at: string; kind: string; phone: string; customer: string | null; from: string | null; to: string | null; by: string | null; reason: string | null; ref: string | null; result: CaseStatus | null };
type Period = "day" | "week" | "month" | "custom";

const KIND: Record<string, { ar: string; en: string; color: string }> = {
  transfer: { ar: "نقل بين الموظفين", en: "Agent to agent", color: "#D99A3D" },
  break_move: { ar: "نقل بسبب بريك", en: "Moved for a break", color: "#8C7C82" },
  assigned: { ar: "من الكول سنتر", en: "From the call center", color: "#6E8CA0" },
  returned_to_sender: { ar: "رجوع للكول سنتر", en: "Back to the call center", color: "#93AC79" },
  escalated: { ar: "تصعيد للمدير", en: "Escalated", color: "#CC7A5C" },
  escalation_returned: { ar: "المدير رجّعها", en: "Manager handed it back", color: "#CC7A5C" },
  escalation_closed: { ar: "المدير قفلها", en: "Manager closed it", color: "#CC7A5C" },
};
export const PERIOD_LABEL: Record<Period, [string, string]> = { day: ["النهارده", "Today"], week: ["7 أيام", "7 days"], month: ["30 يوم", "30 days"], custom: ["فترة", "Range"] };

/** Task 15: every chat that moved between people — who, to whom, why, when, and how it ended. */
export function SupportTransfersReport({ onOpenHistory }: { onOpenHistory: (phone: string) => void }) {
  const { isAr, t } = useSupportT();
  const [period, setPeriod] = useState<Period>("week");
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [kind, setKind] = useState<string>("all");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(false);
  const qs = period === "custom" ? `period=custom&from=${from}&to=${to}` : `period=${period}`;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const j = await fetch(`/api/support/transfers?${qs}`, { cache: "no-store" }).then((r) => r.json());
      if (j.ok) setRows(j.rows);
    } finally {
      setLoading(false);
    }
  }, [qs]);
  useEffect(() => void load(), [load]);

  const shown = (rows || []).filter((r) => kind === "all" || r.kind === kind);
  const counts = Object.fromEntries(Object.keys(KIND).map((k) => [k, (rows || []).filter((r) => r.kind === k).length]));

  return (
    <div className="space-y-4 p-4 md:p-6" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
          <ArrowLeftRight className="h-5 w-5" style={{ color: "var(--mc-amber)" }} /> {t("تقرير التحويلات", "Transfers report")}
        </h2>
        <div className="ms-auto flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-1">
          {(["day", "week", "month", "custom"] as Period[]).map((p) => (
            <button key={p} onClick={() => setPeriod(p)} className="rounded-xl px-3 py-1.5 text-xs font-extrabold text-slate-600" style={period === p ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined}>
              {PERIOD_LABEL[p][isAr ? 0 : 1]}
            </button>
          ))}
        </div>
        {period === "custom" && (
          <div className="flex items-center gap-1.5">
            <input type="date" className={`${inputCls} !w-auto !py-1.5`} value={from} onChange={(e) => setFrom(e.target.value)} />
            <span className="text-xs text-slate-400">→</span>
            <input type="date" className={`${inputCls} !w-auto !py-1.5`} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
        <GhostButton onClick={() => void load()} title={t("تحديث", "Refresh")}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
        </GhostButton>
        <a href={`/api/support/export?report=transfers&${qs}&lang=${isAr ? "ar" : "en"}`} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">
          <Download className="h-3.5 w-3.5" /> {t("إكسل", "Excel")}
        </a>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button onClick={() => setKind("all")} className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-extrabold text-slate-600" style={kind === "all" ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined}>
          {t("الكل", "All")} {rows?.length ?? 0}
        </button>
        {Object.entries(KIND).map(([k, v]) => (
          <button key={k} onClick={() => setKind(k)} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-extrabold text-slate-600" style={kind === k ? { background: `${v.color}22`, color: v.color } : undefined}>
            <span className="h-2 w-2 rounded-full" style={{ background: v.color }} /> {isAr ? v.ar : v.en} {counts[k]}
          </button>
        ))}
      </div>

      <div className="overflow-x-auto rounded-3xl border border-slate-200 bg-white shadow-sm">
        {rows === null ? (
          <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-slate-400" />
        ) : (
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-[11px] font-extrabold text-slate-500">
                {[t("الوقت", "Time"), t("النوع", "Type"), t("العميل", "Customer"), t("المحوِّل", "From"), t("المحوَّل له", "To"), t("السبب", "Reason"), t("النتيجة", "Result")].map((h) => (
                  <th key={h} className="px-3 py-2.5 text-start">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-10 text-center text-sm font-semibold text-slate-400">{t("مفيش تحويلات في الفترة دي.", "No transfers in this period.")}</td>
                </tr>
              )}
              {shown.map((r, i) => {
                const k = KIND[r.kind] || { ar: r.kind, en: r.kind, color: KIND.transfer.color };
                return (
                  <tr key={i} className="border-t border-slate-100 align-top">
                    <td className="whitespace-nowrap px-3 py-2.5 text-xs font-bold text-slate-500">{cairoTime(r.at, isAr)}</td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={{ background: `${k.color}22`, color: k.color }}>
                        {isAr ? k.ar : k.en}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <button onClick={() => onOpenHistory(r.phone)} className="text-start font-extrabold text-slate-800 hover:underline">{r.customer || r.phone}</button>
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-700">{r.from || "—"}</td>
                    <td className="px-3 py-2.5 font-bold text-slate-700">{r.to === "المدير" ? t("المدير", "The manager") : r.to || "—"}</td>
                    <td className="max-w-[280px] px-3 py-2.5 text-xs font-semibold text-slate-600">
                      {trSystemText(r.reason, isAr) || "—"}
                      {r.ref && <span className="ms-1 text-slate-400">({r.ref})</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.result ? (
                        <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={{ background: `${STATUS[r.result].dot}22`, color: STATUS[r.result].dot }}>
                          {isAr ? STATUS[r.result].ar : STATUS[r.result].en}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
