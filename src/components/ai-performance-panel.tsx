"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, GraduationCap, Loader2, Sparkles } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type AgentQ = {
  username: string;
  name: string;
  analyzed: number;
  quality: number;
  satisfaction: number;
  salesLikelihood: number;
  needsTraining: number;
};
type QData = {
  ok: boolean;
  analyzedTotal: number;
  overall: { quality: number; satisfaction: number; salesLikelihood: number; needsTraining: number } | null;
  agents: AgentQ[];
};

function scoreColor(n: number): string {
  return n >= 75 ? "text-emerald-600" : n >= 55 ? "text-amber-600" : "text-rose-600";
}

export function AiPerformancePanel() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [data, setData] = useState<QData | null>(null);
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/ai/agent-quality");
      const j = await res.json();
      if (j.ok) setData(j as QData);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runBatch = async () => {
    setAnalyzing(true);
    setMsg("");
    try {
      const res = await fetch("/api/ai/analyze-batch", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limit: 6 }),
      });
      const j = await res.json();
      if (j.ok) {
        setMsg(t(`تم تحليل ${j.analyzed} محادثة`, `Analyzed ${j.analyzed} conversations`));
        await load();
      } else {
        setMsg(j.error || t("فشل التحليل", "Analysis failed"));
      }
    } catch {
      setMsg(t("خطأ", "Error"));
    } finally {
      setAnalyzing(false);
      setTimeout(() => setMsg(""), 6000);
    }
  };

  return (
    <div className="mt-4 overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <p className="flex items-center gap-2 text-sm font-black text-slate-700">
          <Bot className="h-4 w-4 text-violet-600" />
          {t("تحليل الأداء بالذكاء الاصطناعي", "AI performance analysis")}
        </p>
        <div className="flex items-center gap-2">
          {msg && <span className="text-[11px] font-bold text-slate-500">{msg}</span>}
          <button
            onClick={runBatch}
            disabled={analyzing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-violet-700 disabled:opacity-50"
          >
            {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {t("تحليل محادثات جديدة", "Analyze new chats")}
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 py-8 text-slate-400"><Loader2 className="h-4 w-4 animate-spin" />{t("جاري التحميل...", "Loading...")}</div>
      ) : !data || data.analyzedTotal === 0 ? (
        <div className="flex flex-col items-center gap-2 py-8 text-center text-slate-400">
          <Bot className="h-8 w-8" />
          <p className="text-sm font-bold">{t("لا توجد تحليلات بعد — اضغط \"تحليل محادثات جديدة\"", 'No analyses yet — click "Analyze new chats"')}</p>
        </div>
      ) : (
        <>
          {data.overall && (
            <div className="grid grid-cols-3 gap-px bg-slate-100">
              <div className="bg-white p-3 text-center">
                <p className="text-[11px] font-bold text-slate-400">{t("جودة الردود", "Reply quality")}</p>
                <p className={`text-xl font-black ${scoreColor(data.overall.quality)}`}>{data.overall.quality}%</p>
              </div>
              <div className="bg-white p-3 text-center">
                <p className="text-[11px] font-bold text-slate-400">{t("رضا العملاء", "Satisfaction")}</p>
                <p className={`text-xl font-black ${scoreColor(data.overall.satisfaction)}`}>{data.overall.satisfaction}%</p>
              </div>
              <div className="bg-white p-3 text-center">
                <p className="text-[11px] font-bold text-slate-400">{t("احتمال البيع", "Sales likelihood")}</p>
                <p className={`text-xl font-black ${scoreColor(data.overall.salesLikelihood)}`}>{data.overall.salesLikelihood}%</p>
              </div>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-y border-slate-100 bg-slate-50 text-[11px] font-black uppercase text-slate-400">
                  <th className="px-4 py-2 text-start">{t("الموظف", "Agent")}</th>
                  <th className="px-3 py-2 text-center">{t("محلَّلة", "Analyzed")}</th>
                  <th className="px-3 py-2 text-center">{t("الجودة", "Quality")}</th>
                  <th className="px-3 py-2 text-center">{t("الرضا", "Satisfaction")}</th>
                  <th className="px-3 py-2 text-center">{t("البيع", "Sales")}</th>
                  <th className="px-3 py-2 text-center">{t("تدريب", "Training")}</th>
                </tr>
              </thead>
              <tbody>
                {data.agents.map((a) => (
                  <tr key={a.username} className="border-b border-slate-50 last:border-0 hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-bold text-slate-700">{a.name}</td>
                    <td className="px-3 py-2.5 text-center font-bold text-slate-500">{a.analyzed}</td>
                    <td className={`px-3 py-2.5 text-center font-black ${scoreColor(a.quality)}`}>{a.quality}%</td>
                    <td className={`px-3 py-2.5 text-center font-bold ${scoreColor(a.satisfaction)}`}>{a.satisfaction}%</td>
                    <td className={`px-3 py-2.5 text-center font-bold ${scoreColor(a.salesLikelihood)}`}>{a.salesLikelihood}%</td>
                    <td className="px-3 py-2.5 text-center">
                      {a.needsTraining > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-700">
                          <GraduationCap className="h-3 w-3" />{a.needsTraining}
                        </span>
                      ) : (
                        <span className="text-emerald-600">✓</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
