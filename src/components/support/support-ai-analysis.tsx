"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Bot, CheckCircle2, Lightbulb, Loader2, Sparkles, ThumbsDown, ThumbsUp, Wrench } from "lucide-react";
import { STATUS, PrimaryButton, inputCls, cairoTime, minutesLabel, supportPost, errText, productName, useSupportT } from "@/components/support/support-ui";

type Report = {
  id: number;
  label: string | null;
  created_by_name: string | null;
  model: string | null;
  cases_analyzed: number;
  error: string | null;
  created_at: string;
  result: {
    summary: string;
    service_rating: { score: number; label: string; strengths: string[]; weaknesses: string[] };
    recurring_issues: { issue: string; count: number; devices: string[]; examples: string[]; fix_suggestion: string }[];
    agents: { username: string; name: string; score: number; solved: number; new_cases: number; first_response_avg_min: number | null; kpi_verdict: string; strengths: string[]; improve: string[] }[];
    recommendations: string[];
  } | null;
};
type ListItem = { id: number; label: string | null; created_at: string; model: string | null; error: string | null };

const scoreColor = (s: number) => (s >= 80 ? STATUS.solved.dot : s >= 60 ? "#D99A3D" : "#CC7A5C");

/**
 * Claude's read of the team for the dashboard's period (owner, 28 Nov): solved per agent,
 * the recurring faults, a service rating, and each agent's KPI verdict. Reports are kept,
 * so reopening one costs nothing; "Analyze" runs a fresh one — written in the language
 * the manager's screen is in when he presses it.
 */
export function SupportAiAnalysis({ period, from, to }: { period: string; from: string; to: string }) {
  const { isAr, t } = useSupportT();
  const [list, setList] = useState<ListItem[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async (id?: number) => {
    setLoading(true);
    try {
      const j = await fetch(`/api/support/ai-analysis${id ? `?id=${id}` : ""}`, { cache: "no-store" }).then((r) => r.json());
      if (j.ok) {
        setList(j.list || []);
        setReport(j.report || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function run() {
    setRunning(true);
    setErr("");
    const lang = isAr ? "ar" : "en";
    const r = await supportPost<{ report?: Report }>("/api/support/ai-analysis", period === "custom" ? { period, from, to, lang } : { period, lang });
    setRunning(false);
    if (!r.ok) setErr(errText(r, isAr));
    if (r.report) setReport(r.report);
    await load(r.report?.id);
  }

  const res = report?.result;
  const simulated = report?.model === "local-simulated";
  const maxIssue = Math.max(1, ...(res?.recurring_issues || []).map((i) => i.count));

  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 text-sm font-extrabold text-slate-800">
          <Sparkles className="h-4 w-4" style={{ color: "var(--mc-amber)" }} /> {t("تحليل Claude للفريق", "Claude's team analysis")}
        </p>
        {simulated && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-extrabold text-slate-500">
            {t("تحليل تجريبي — النسخة المحلية مش متوصلة بـClaude", "Trial analysis — the local copy is not connected to Claude")}
          </span>
        )}
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {list.length > 0 && (
            <select className={`${inputCls} !w-auto !py-1.5 !text-xs`} value={report?.id || ""} onChange={(e) => void load(Number(e.target.value))}>
              {list.map((x) => (
                <option key={x.id} value={x.id}>
                  {cairoTime(x.created_at, isAr)} — {x.label}
                  {x.error ? t(" (فشل)", " (failed)") : ""}
                </option>
              ))}
            </select>
          )}
          <PrimaryButton className="!px-3 !py-1.5 !text-xs" disabled={running} onClick={() => void run()}>
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
            {running ? t("Claude بيقرا المحادثات…", "Claude is reading the chats…") : t("حلّل الفترة دي", "Analyze this period")}
          </PrimaryButton>
        </div>
      </div>
      {err && <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-600">{err}</p>}
      {running && <p className="mb-3 text-xs font-semibold text-slate-400">{t("بياخد من نص دقيقة لدقيقتين حسب عدد المحادثات.", "Takes 30 seconds to 2 minutes depending on the number of chats.")}</p>}
      {loading && !report && <Loader2 className="mx-auto h-6 w-6 animate-spin text-slate-400" />}
      {!loading && !report && !running && (
        <p className="rounded-2xl bg-slate-50 px-4 py-6 text-center text-sm font-semibold text-slate-500">
          {t(
            "لسه مفيش تحليل. اختار الفترة فوق ودوس «حلّل الفترة دي» — Claude هيقرا محادثات الفترة ويطلع الأعطال المتكررة وتقييم الخدمة وتقييم كل موظف.",
            "No analysis yet. Pick the period above and press “Analyze this period” — Claude reads the period's chats and reports the recurring faults, a service rating and a rating for each agent.",
          )}
        </p>
      )}

      {res && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
            <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
              <div className="relative h-28 w-28">
                <svg viewBox="0 0 36 36" className="h-28 w-28 -rotate-90">
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke="currentColor" strokeWidth="3" className="text-slate-200" />
                  <circle cx="18" cy="18" r="15.5" fill="none" stroke={scoreColor(res.service_rating.score)} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(res.service_rating.score / 100) * 97.4} 97.4`} />
                </svg>
                <span className="absolute inset-0 flex items-center justify-center text-2xl font-black text-slate-900">{res.service_rating.score}</span>
              </div>
              <p className="mt-2 text-sm font-extrabold" style={{ color: scoreColor(res.service_rating.score) }}>{res.service_rating.label || "—"}</p>
              <p className="text-[11px] font-bold text-slate-400">{t("تقييم الخدمة", "Service rating")} — {report?.label}</p>
            </div>
            <div className="space-y-3">
              <p className="text-sm font-semibold leading-7 text-slate-700">{res.summary}</p>
              <div className="grid gap-3 md:grid-cols-2">
                <ListBox icon={<ThumbsUp className="h-3.5 w-3.5" />} title={t("نقط القوة", "Strengths")} items={res.service_rating.strengths} color={STATUS.solved.dot} />
                <ListBox icon={<ThumbsDown className="h-3.5 w-3.5" />} title={t("نقط الضعف", "Weaknesses")} items={res.service_rating.weaknesses} color="#CC7A5C" />
              </div>
            </div>
          </div>

          <section>
            <p className="mb-2 flex items-center gap-2 text-xs font-extrabold text-slate-500">
              <AlertTriangle className="h-4 w-4" /> {t("الأعطال المتكررة", "Recurring faults")}
            </p>
            {res.recurring_issues.length === 0 && <p className="text-sm font-semibold text-slate-400">{t("مفيش أعطال متكررة في الفترة دي.", "No recurring faults in this period.")}</p>}
            <div className="space-y-2">
              {res.recurring_issues.map((i, k) => (
                <div key={k} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <b className="text-sm text-slate-800">{i.issue}</b>
                    <span className="rounded-full px-2 py-0.5 text-[11px] font-extrabold" style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}>{t(`${i.count} حالة`, `${i.count} case(s)`)}</span>
                    {i.devices.map((dv) => (
                      <span key={dv} className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-500">{productName(dv, isAr)}</span>
                    ))}
                    <span className="ms-auto text-[10px] font-bold text-slate-400">{i.examples.join(" ")}</span>
                  </div>
                  <div className="mt-2 h-1.5 rounded-full bg-slate-200">
                    <div className="h-1.5 rounded-full" style={{ width: `${(i.count / maxIssue) * 100}%`, background: "var(--mc-amber-fill, #D99A3D)" }} />
                  </div>
                  {i.fix_suggestion && (
                    <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-slate-600">
                      <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {i.fix_suggestion}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section>
            <p className="mb-2 flex items-center gap-2 text-xs font-extrabold text-slate-500">
              <CheckCircle2 className="h-4 w-4" /> {t("تقييم كل موظف (KPI)", "Each agent's rating (KPI)")}
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {res.agents.map((a) => (
                <div key={a.username} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-base font-black text-white" style={{ background: scoreColor(a.score) }}>{a.score}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-slate-800">{a.name}</p>
                      <p className="text-[11px] font-bold text-slate-400">
                        {t(`حل ${a.solved} من ${a.new_cases}`, `Solved ${a.solved} of ${a.new_cases}`)} · {t("أول رد", "first reply")} {minutesLabel(a.first_response_avg_min, isAr)}
                      </p>
                    </div>
                  </div>
                  {a.kpi_verdict && <p className="mt-2 text-xs font-semibold leading-6 text-slate-600">{a.kpi_verdict}</p>}
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <ListBox title={t("كويس في", "Good at")} items={a.strengths} color={STATUS.solved.dot} small />
                    <ListBox title={t("محتاج يحسّن", "Needs to improve")} items={a.improve} color="#CC7A5C" small />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {res.recommendations.length > 0 && (
            <section>
              <p className="mb-2 flex items-center gap-2 text-xs font-extrabold text-slate-500">
                <Lightbulb className="h-4 w-4" /> {t("توصيات للمدير", "Recommendations for the manager")}
              </p>
              <ol className="list-inside list-decimal space-y-1 rounded-2xl bg-slate-50 p-3 text-sm font-semibold text-slate-700">
                {res.recommendations.map((r, k) => (
                  <li key={k}>{r}</li>
                ))}
              </ol>
            </section>
          )}
          <p className="text-[10px] font-bold text-slate-400">
            {t(`قرا ${report?.cases_analyzed} محادثة`, `Read ${report?.cases_analyzed} chat(s)`)} · {report?.model} · {report?.created_by_name || ""} · {cairoTime(report?.created_at, isAr)} —{" "}
            {t("الأرقام (الحل وأول رد) من النظام نفسه، والتحليل من Claude.", "The numbers (solved, first reply) come from the system; the analysis comes from Claude.")}
          </p>
        </div>
      )}
      {report && !res && report.error && <p className="text-xs font-bold text-rose-600">{t("آخر تحليل فشل:", "The last analysis failed:")} {report.error}</p>}
    </div>
  );
}

function ListBox({ title, items, color, icon, small = false }: { title: string; items: string[]; color: string; icon?: React.ReactNode; small?: boolean }) {
  if (!items?.length) return null;
  return (
    <div className="rounded-xl p-2.5" style={{ background: `${color}14` }}>
      <p className="mb-1 flex items-center gap-1 text-[11px] font-extrabold" style={{ color }}>
        {icon} {title}
      </p>
      <ul className={`space-y-0.5 ${small ? "text-[11px]" : "text-xs"} font-semibold text-slate-600`}>
        {items.map((x, k) => (
          <li key={k}>• {x}</li>
        ))}
      </ul>
    </div>
  );
}
