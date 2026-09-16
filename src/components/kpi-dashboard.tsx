"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw, Trophy, Target, Save } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Metric = { key: string; ar: string; en: string; unit: string; actual: number; target: number; weight: number; attainment: number };
type Row = { username: string; name: string; team: string; brand: string; score: number; metrics: Metric[] };

const TEAMS: Array<{ key: string; ar: string; en: string }> = [
  { key: "call_center", ar: "كول سنتر مبيعات", en: "Sales Call Center" },
  { key: "sanad", ar: "سند", en: "Sanad" },
  { key: "moderation", ar: "مودريشن", en: "Moderation" },
  { key: "birdie_support", ar: "الدعم الفني", en: "Tech Support" },
];

function scoreTone(s: number) {
  if (s >= 100) return "bg-emerald-100 text-emerald-700";
  if (s >= 70) return "bg-amber-100 text-amber-700";
  return "bg-rose-100 text-rose-700";
}

export function KpiDashboard() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const now = new Date();
  const [team, setTeam] = useState("call_center");
  const [period, setPeriod] = useState(`${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`);
  const [rows, setRows] = useState<Row[]>([]);
  const [summary, setSummary] = useState<{ agents: number; avgScore: number }>({ agents: 0, avgScore: 0 });
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState<Record<string, number>>({}); // `${username}|${key}` -> target
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setEditing(false);
    setEdits({});
    try {
      const r = await fetch(`/api/hr/kpi?team=${encodeURIComponent(team)}&period=${period}`, { cache: "no-store" });
      const j = await r.json();
      if (j.ok) {
        setRows(j.rows || []);
        setSummary(j.summary || { agents: 0, avgScore: 0 });
      }
    } finally {
      setLoading(false);
    }
  }, [team, period]);

  useEffect(() => { void load(); }, [load]);

  const cols = rows[0]?.metrics.map((m) => ({ key: m.key, ar: m.ar, en: m.en, unit: m.unit })) || [];

  async function saveTargets() {
    setSaving(true);
    try {
      const entries = Object.entries(edits);
      for (const [k, target] of entries) {
        const [username, metric_key] = k.split("|");
        await fetch("/api/hr/kpi/target", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ agent_username: username, metric_key, period, target }),
        });
      }
      await load();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <select value={team} onChange={(e) => setTeam(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:border-emerald-400">
          {TEAMS.map((x) => <option key={x.key} value={x.key}>{isAr ? x.ar : x.en}</option>)}
        </select>
        <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 outline-none focus:border-emerald-400" />
        <button onClick={() => void load()} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button>
        <div className="ms-auto flex items-center gap-2">
          {editing ? (
            <>
              <button onClick={() => void saveTargets()} disabled={saving} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-black text-white hover:bg-emerald-700 disabled:opacity-50">
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}{t("حفظ الأهداف", "Save targets")}
              </button>
              <button onClick={() => { setEditing(false); setEdits({}); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">{t("إلغاء", "Cancel")}</button>
            </>
          ) : (
            <button onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100">
              <Target className="h-3.5 w-3.5" />{t("تعديل الأهداف", "Edit targets")}
            </button>
          )}
        </div>
      </div>

      {/* Summary */}
      <div className="flex flex-wrap gap-3">
        <div className="rounded-2xl border border-slate-200 bg-white px-5 py-3">
          <p className="text-xs font-bold text-slate-400">{t("عدد الموظفين", "Employees")}</p>
          <p className="text-2xl font-black text-slate-900">{summary.agents}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3">
          <p className="text-xs font-bold text-emerald-500">{t("متوسط الأداء", "Avg score")}</p>
          <p className="text-2xl font-black text-emerald-700">{summary.avgScore}%</p>
        </div>
      </div>

      {/* Leaderboard */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <th className="p-2 text-center">#</th>
              <th className="p-3 text-start">{t("الموظف", "Employee")}</th>
              {cols.map((c) => (
                <th key={c.key} className="p-2 text-center text-xs">{isAr ? c.ar : c.en}{c.unit ? ` (${c.unit})` : ""}</th>
              ))}
              <th className="p-2 text-center">{t("النتيجة", "Score")}</th>
            </tr>
          </thead>
          <tbody>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={cols.length + 3} className="p-8 text-center text-slate-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={cols.length + 3} className="p-8 text-center text-slate-400">{t("لا يوجد بيانات", "No data")}</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={r.username} className="border-b border-slate-50 hover:bg-slate-50/60">
                  <td className="p-2 text-center font-black text-slate-400">
                    {i === 0 ? <Trophy className="mx-auto h-4 w-4 text-amber-500" /> : i + 1}
                  </td>
                  <td className="p-3 font-bold text-slate-800">{r.name}</td>
                  {r.metrics.map((m) => (
                    <td key={m.key} className="p-2 text-center">
                      <div className="font-black text-slate-900">{m.actual.toLocaleString()}</div>
                      {editing ? (
                        <input
                          type="number"
                          defaultValue={m.target}
                          onChange={(e) => setEdits((p) => ({ ...p, [`${r.username}|${m.key}`]: Number(e.target.value) }))}
                          className="mt-1 w-16 rounded border border-emerald-300 px-1 py-0.5 text-center text-[11px] outline-none"
                        />
                      ) : (
                        <div className="text-[10px] font-semibold text-slate-400">{t("هدف", "tgt")} {m.target.toLocaleString()}</div>
                      )}
                      <div className={`mt-0.5 inline-block rounded-full px-1.5 text-[10px] font-black ${scoreTone(m.attainment)}`}>{m.attainment}%</div>
                    </td>
                  ))}
                  <td className="p-2 text-center">
                    <span className={`inline-block rounded-full px-2.5 py-1 text-sm font-black ${scoreTone(r.score)}`}>{r.score}%</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400">
        {t("الأكتشوال يُحسب تلقائيًا من داتا السيستم (المكالمات + العملاء). المبيعات/التبرعات/التذاكر تُضاف كمصادر لاحقًا.", "Actuals auto-computed from system data (calls + customers). Sales/donations/tickets sources come next.")}
      </p>
    </div>
  );
}
