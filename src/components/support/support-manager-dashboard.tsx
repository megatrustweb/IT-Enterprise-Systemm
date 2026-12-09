"use client";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckCircle2, UserPlus, Clock3, Coffee, Download, Inbox, Loader2, PhoneOff, RefreshCw, Settings2, ShieldAlert, Timer, TrendingUp, Undo2, Users, Wrench, ArrowLeftRight, Headphones } from "lucide-react";
import { SupportTeamManager } from "@/components/support-team-manager";
import { SupportAiAnalysis } from "@/components/support/support-ai-analysis";
import { SupportReviewList } from "@/components/support/support-review-list";
import { PERIOD_LABEL } from "@/components/support/support-transfers-report";
import { STATUS, STATUS_ORDER, Modal, PrimaryButton, GhostButton, Field, inputCls, supportPost, errText, minutesLabel, timeAgo, useSupportT, type CasesFeed } from "@/components/support/support-ui";

type Agent = {
  username: string; name: string; role: string; online: boolean; on_break: boolean; break_since: string | null; last_seen_at: string | null;
  new_cases: number; solved: number; open_now: Record<string, number>; no_answer: number; maintenance: number; escalated: number;
  transfers_out: number; transfers_in: number; messages_sent: number; first_response_avg_min: number | null; first_response_median_min: number | null;
  resolution_avg_min: number | null; solve_rate: number | null; no_answer_rate: number | null; break_minutes: number;
};
type Dash = {
  range: { from: string; to: string; label: string; label_en: string };
  agents: Agent[];
  totals: { new_cases: number; solved: number; open_now: Record<string, number>; unassigned: number; from_call_center: number; transfers: number; break_moves: number; escalations: number; no_answer_moves: number; first_response_avg_min: number | null; first_response_median_min: number | null; resolution_avg_min: number | null; solve_rate: number | null };
  days: { day: string; opened: number; solved: number }[];
  escalations: { phone: string; name: string | null; by: string | null; reason: string | null; since: string; opened_at: string }[];
};
type Period = "day" | "week" | "month" | "custom";

/**
 * The support manager's page (MC-SUP-01 tasks 3, 10-11, 13, 16, 21): the team's numbers
 * for a day / week / month, who is online or on break (and the break switch for anyone),
 * the escalation queue with his decisions, Claude's analysis, the distribution mode,
 * new agents, and Excel exports.
 */
export function SupportManagerDashboard({ feed, refreshFeed, onOpenHistory }: { feed: CasesFeed | null; refreshFeed: () => Promise<void> | void; onOpenHistory?: (phone: string) => void }) {
  const { isAr, t } = useSupportT();
  const [period, setPeriod] = useState<Period>("day");
  const [from, setFrom] = useState(() => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [d, setD] = useState<Dash | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [ticketFor, setTicketFor] = useState<string | null>(null);
  const [ticket, setTicket] = useState("");
  const [ticketErr, setTicketErr] = useState("");
  const [newAgent, setNewAgent] = useState(false);

  const qs = period === "custom" ? `period=custom&from=${from}&to=${to}` : `period=${period}`;
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const j = await fetch(`/api/support/dashboard?${qs}`, { cache: "no-store" }).then((r) => r.json());
      if (j.ok) setD(j);
    } finally {
      setLoading(false);
    }
  }, [qs]);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  const say = (x: string) => {
    setMsg(x);
    setTimeout(() => setMsg(""), 4000);
  };
  const first = (n: string | null | undefined, fallback: string) => (n || fallback).split(" ")[0];
  async function toggleBreak(a: Agent) {
    setBusy(a.username);
    const r = await supportPost<{ moved?: number; kept?: number; assigned?: number }>("/api/support/break", { on: !a.on_break, username: a.username });
    setBusy("");
    if (!r.ok) return say(errText(r, isAr));
    const nm = first(a.name, "");
    if (!a.on_break) {
      const kept = r.kept ? t(` (${r.kept} فضلوا معاه: مفيش حد متاح)`, ` (${r.kept} stayed: nobody is free)`) : "";
      say(t(`${nm} في بريك — اتنقل ${r.moved ?? 0} شات`, `${nm} is on break — ${r.moved ?? 0} chat(s) moved`) + kept);
    } else say(t(`${nm} رجع من البريك`, `${nm} is back from break`));
    await Promise.all([load(), refreshFeed()]);
  }
  async function decide(phone: string, decision: "return" | "solve") {
    setBusy(phone);
    const r = await supportPost("/api/support/cases/action", { phone, action: "decide", decision });
    setBusy("");
    if (!r.ok) return say(errText(r, isAr));
    say(decision === "return" ? t("رجعت لنفس الموظف", "Back to the same agent") : t("اتقفلت", "Closed"));
    await Promise.all([load(), refreshFeed()]);
  }
  async function decideMaintenance() {
    if (!ticketFor) return;
    setBusy(ticketFor);
    setTicketErr("");
    const r = await supportPost("/api/support/cases/action", { phone: ticketFor, action: "decide", decision: "maintenance", ticket });
    setBusy("");
    if (!r.ok) return setTicketErr(errText(r, isAr));
    setTicketFor(null);
    setTicket("");
    say(t("اتحولت لصيانة", "Moved to maintenance"));
    await Promise.all([load(), refreshFeed()]);
  }
  async function saveSettings(patch: Record<string, unknown>) {
    setBusy("settings");
    const r = await supportPost("/api/support/settings", patch);
    setBusy("");
    if (!r.ok) return say(errText(r, isAr));
    say(t("اتحفظ", "Saved"));
    await refreshFeed();
  }
  async function runNoAnswer() {
    setBusy("noanswer");
    const r = await supportPost<{ moved?: number; checked?: number }>("/api/support/cron/no-answer?force=1", {});
    setBusy("");
    say(r.ok ? t(`اتراجع ${r.checked ?? 0} شات — اتحول ${r.moved ?? 0} لـ«لم يرد»`, `${r.checked ?? 0} chat(s) checked — ${r.moved ?? 0} moved to No Answer`) : errText(r, isAr));
    await Promise.all([load(), refreshFeed()]);
  }

  const tot = d?.totals;
  const agents = (d?.agents || []).filter((a) => a.role !== "manager");
  const rangeLabel = d ? (isAr ? d.range.label : d.range.label_en) : "";
  const exportUrl = (report: string) => `/api/support/export?report=${report}&${qs}&lang=${isAr ? "ar" : "en"}`;
  const maxDay = Math.max(1, ...(d?.days || []).map((x) => Math.max(x.opened, x.solved)));
  const mins = (m: number | null | undefined) => minutesLabel(m, isAr);
  const stLabel = (s: string) => (isAr ? STATUS[s as keyof typeof STATUS].ar : STATUS[s as keyof typeof STATUS].en);

  return (
    <div className="space-y-5 p-4 md:p-6" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-slate-900">
          <BarChart3 className="h-5 w-5" style={{ color: "var(--mc-amber)" }} /> {t("لوحة مدير الدعم الفني", "Technical support — manager dashboard")}
        </h2>
        <div className="ms-auto flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white p-1">
          {(["day", "week", "month", "custom"] as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              className="rounded-xl px-3 py-1.5 text-xs font-extrabold text-slate-600"
              style={period === p ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)" } : undefined}
            >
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
        <GhostButton onClick={() => void load()}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> {t("تحديث", "Refresh")}
        </GhostButton>
      </div>
      {msg && <p className="rounded-xl px-3 py-2 text-sm font-extrabold" style={{ background: "var(--mc-amber-soft)", color: "var(--mc-amber)" }}>{msg}</p>}

      {!d && <Loader2 className="mx-auto h-7 w-7 animate-spin text-slate-400" />}
      {d && tot && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
            <Tile icon={<Inbox className="h-4 w-4" />} label={t(`حالات جديدة — ${rangeLabel}`, `New cases — ${rangeLabel}`)} value={tot.new_cases} sub={tot.from_call_center ? t(`منها ${tot.from_call_center} من الكول سنتر`, `${tot.from_call_center} from the call center`) : undefined} />
            <Tile icon={<CheckCircle2 className="h-4 w-4" />} label={t("تم الحل", "Solved")} value={tot.solved} sub={tot.solve_rate != null ? t(`نسبة الحل ${tot.solve_rate}%`, `Solve rate ${tot.solve_rate}%`) : undefined} color={STATUS.solved.dot} />
            <Tile icon={<Timer className="h-4 w-4" />} label={t("متوسط أول رد", "Avg first response")} value={mins(tot.first_response_avg_min)} sub={tot.first_response_median_min != null ? t(`الوسيط ${mins(tot.first_response_median_min)}`, `median ${mins(tot.first_response_median_min)}`) : undefined} />
            <Tile icon={<Clock3 className="h-4 w-4" />} label={t("متوسط وقت الحل", "Avg time to solve")} value={mins(tot.resolution_avg_min)} />
            <Tile icon={<PhoneOff className="h-4 w-4" />} label={t("اتحولت «لم يرد»", "Moved to No Answer")} value={tot.no_answer_moves} color={STATUS.no_answer.dot} />
            <Tile icon={<ArrowLeftRight className="h-4 w-4" />} label={t("نقل بين الموظفين", "Agent-to-agent transfers")} value={tot.transfers} sub={tot.break_moves ? t(`+ ${tot.break_moves} بسبب البريك`, `+ ${tot.break_moves} for breaks`) : undefined} />
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="mb-3 text-xs font-extrabold text-slate-500">{t("مفتوح دلوقتي", "Open now")}</p>
            <div className="flex flex-wrap gap-2">
              {STATUS_ORDER.filter((s) => s !== "solved").map((s) => (
                <span key={s} className="inline-flex items-center gap-2 rounded-2xl px-3 py-2 text-sm font-extrabold" style={{ background: `${STATUS[s].dot}1f`, color: STATUS[s].dot }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: STATUS[s].dot }} /> {stLabel(s)}
                  <span className="text-lg">{tot.open_now[s] ?? 0}</span>
                </span>
              ))}
              {tot.unassigned > 0 && (
                <span className="inline-flex items-center gap-2 rounded-2xl bg-rose-50 px-3 py-2 text-sm font-extrabold text-rose-600">
                  {t("مستنية موظف متاح", "Waiting for a free agent")} <span className="text-lg">{tot.unassigned}</span>
                </span>
              )}
            </div>
          </div>

          {/* The team: numbers per agent + online / break, the break switch (task 16), new agent. */}
          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center gap-2">
              <p className="flex items-center gap-2 text-xs font-extrabold text-slate-500">
                <Users className="h-4 w-4" /> {t(`الفريق — ${rangeLabel}`, `Team — ${rangeLabel}`)}
              </p>
              <PrimaryButton className="ms-auto !px-3 !py-1.5 !text-xs" onClick={() => setNewAgent(true)}>
                <UserPlus className="h-3.5 w-3.5" /> {t("موظف جديد", "New agent")}
              </PrimaryButton>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="bg-slate-50 text-[11px] font-extrabold text-slate-500">
                    {[
                      t("الموظف", "Agent"), t("ليدز جديدة", "New cases"), t("تم الحل", "Solved"), t("أول رد", "First reply"), t("وقت الحل", "Time to solve"),
                      t("لم يرد", "No answer"), t("صيانة / تصعيد", "Maint. / Escal."), t("نقل منه/ليه", "Moved out/in"), t("مفتوح معاه", "Open with them"), t("البريك", "Break"),
                    ].map((h) => (
                      <th key={h} className="px-2 py-2 text-start">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {agents.map((a) => (
                    <tr key={a.username} className="border-t border-slate-100 align-top">
                      <td className="px-2 py-2.5">
                        <span className="block font-extrabold text-slate-800">{a.name.split(" ").slice(0, 2).join(" ")}</span>
                        {a.on_break ? (
                          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-extrabold text-amber-700">
                            <Coffee className="h-3 w-3" /> {t("بريك", "Break")} {timeAgo(a.break_since, isAr)}
                          </span>
                        ) : a.online ? (
                          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold" style={{ background: `${STATUS.solved.dot}22`, color: STATUS.solved.dot }}>● {t("متصل", "Online")}</span>
                        ) : (
                          <span className="mt-0.5 block text-[10px] font-bold text-slate-400">
                            {t("مش فاتح", "Offline")}
                            {a.last_seen_at ? ` · ${t("آخر ظهور", "last seen")} ${timeAgo(a.last_seen_at, isAr)}` : ""}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 font-bold">{a.new_cases}</td>
                      <td className="px-2 py-2.5 font-bold">{a.solved}{a.solve_rate != null && <span className="block text-[10px] text-slate-400">{a.solve_rate}%</span>}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 font-bold">{mins(a.first_response_avg_min)}</td>
                      <td className="whitespace-nowrap px-2 py-2.5 font-bold">{mins(a.resolution_avg_min)}</td>
                      <td className="px-2 py-2.5 font-bold">{a.no_answer}{a.no_answer_rate != null && <span className="block text-[10px] text-slate-400">{a.no_answer_rate}%</span>}</td>
                      <td className="px-2 py-2.5 font-bold">{a.maintenance} / {a.escalated}</td>
                      <td className="px-2 py-2.5 font-bold">{a.transfers_out} / {a.transfers_in}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {STATUS_ORDER.filter((s) => s !== "solved" && (a.open_now[s] || 0) > 0).map((s) => (
                            <span key={s} className="whitespace-nowrap rounded-full px-1.5 text-[10px] font-extrabold" style={{ background: `${STATUS[s].dot}22`, color: STATUS[s].dot }}>{stLabel(s)} {a.open_now[s]}</span>
                          ))}
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <GhostButton className="!rounded-lg !px-2 !py-1 !text-[11px]" disabled={busy === a.username} onClick={() => void toggleBreak(a)}>
                          {busy === a.username ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Coffee className="h-3.5 w-3.5" />}
                          {a.on_break ? t("إنهاء", "End") : t("بريك", "Break")}
                        </GhostButton>
                        <span className="mt-0.5 block text-[10px] font-bold text-slate-400">{t(`${mins(a.break_minutes)} بريك`, `${mins(a.break_minutes)} on break`)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Claude reads the period's conversations: faults, service rating, KPI per agent. */}
          <SupportAiAnalysis period={period} from={from} to={to} />

          <div className="grid gap-5 xl:grid-cols-2">
            {/* Escalations waiting for the manager (task 21). */}
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-xs font-extrabold text-slate-500">
                <ShieldAlert className="h-4 w-4" style={{ color: STATUS.escalated.dot }} /> {t(`التصعيدات المستنية قرارك (${d.escalations.length})`, `Escalations waiting for you (${d.escalations.length})`)}
              </p>
              {d.escalations.length === 0 && <p className="text-sm font-semibold text-slate-400">{t("مفيش تصعيدات دلوقتي.", "No escalations right now.")}</p>}
              <div className="space-y-2">
                {d.escalations.map((e) => (
                  <div key={e.phone} className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <b className="text-sm text-slate-800">{e.name || e.phone}</b>
                      <span className="text-[11px] font-bold text-slate-500">{t("من", "from")} {e.by} · {timeAgo(e.since, isAr)}</span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-slate-600">{t("السبب:", "Reason:")} {e.reason || "—"}</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <GhostButton disabled={busy === e.phone} onClick={() => void decide(e.phone, "return")}>
                        <Undo2 className="h-3.5 w-3.5" /> {t(`رجّعها لـ${first(e.by, "الموظف")}`, `Back to ${first(e.by, "the agent")}`)}
                      </GhostButton>
                      <GhostButton disabled={busy === e.phone} onClick={() => { setTicketFor(e.phone); setTicketErr(""); }}>
                        <Wrench className="h-3.5 w-3.5" /> {t("صيانة", "Maintenance")}
                      </GhostButton>
                      <PrimaryButton className="!px-3 !py-1.5 !text-xs" disabled={busy === e.phone} onClick={() => void decide(e.phone, "solve")}>
                        <CheckCircle2 className="h-3.5 w-3.5" /> {t("اقفلها", "Close it")}
                      </PrimaryButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Day by day. */}
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-xs font-extrabold text-slate-500">
                <TrendingUp className="h-4 w-4" /> {t("يوم بيوم", "Day by day")}
                <span className="ms-auto flex items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: STATUS.in_progress.dot }} /> {t("جديدة", "New")}</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: STATUS.solved.dot }} /> {t("اتحلت", "Solved")}</span>
                </span>
              </p>
              <div className="flex h-44 items-end gap-1 overflow-x-auto" dir="ltr">
                {d.days.map((x) => (
                  <div key={x.day} className="flex min-w-[22px] flex-1 flex-col items-center gap-1" title={t(`${x.day}: ${x.opened} جديدة، ${x.solved} اتحلت`, `${x.day}: ${x.opened} new, ${x.solved} solved`)}>
                    <div className="flex h-36 w-full items-end justify-center gap-0.5">
                      <div className="w-2.5 rounded-t" style={{ height: `${(x.opened / maxDay) * 100}%`, background: STATUS.in_progress.dot }} />
                      <div className="w-2.5 rounded-t" style={{ height: `${(x.solved / maxDay) * 100}%`, background: STATUS.solved.dot }} />
                    </div>
                    <span className="text-[9px] font-bold text-slate-400">{x.day.slice(5)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Maintenance tickets + renewal invoices, recorded as typed, for the manager to check. */}
          <SupportReviewList onOpenHistory={(p) => onOpenHistory?.(p)} />

          <div className="grid gap-5 xl:grid-cols-2">
            {/* Distribution + the 5 PM rule (task 3, 13, 19). */}
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-xs font-extrabold text-slate-500">
                <Settings2 className="h-4 w-4" /> {t("التوزيع والقواعد", "Distribution and rules")}
              </p>
              <div className="space-y-4">
                <Field
                  label={t("أسلوب توزيع الليدز الجديدة", "How new cases are distributed")}
                  hint={t("الليد بيروح لموظف متصل ومش في بريك. لو مفيش حد فاتح، لأي حد مش في بريك.", "A new case goes to an online agent who is not on break; if nobody is online, to anyone not on break.")}
                >
                  <div className="flex gap-2">
                    {([["round_robin", t("بالدور", "Round-robin")], ["least_load", t("حسب الضغط (الأقل شاتات مفتوحة)", "By workload (fewest open chats)")]] as const).map(([k, label]) => (
                      <button
                        key={k}
                        disabled={busy === "settings"}
                        onClick={() => void saveSettings({ distribution_mode: k })}
                        className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-extrabold text-slate-600"
                        style={feed?.settings.distribution_mode === k ? { background: "var(--mc-amber-soft)", color: "var(--mc-amber)", borderColor: "var(--mc-amber)" } : undefined}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field
                  label={t("ساعة تحويل «لم يرد» (بتوقيت القاهرة)", "No Answer hour (Cairo time)")}
                  hint={t("أي شات آخر رسالة فيه من الموظف والعميل ما ردش بيتحول «لم يرد» مرة كل يوم في الساعة دي.", "Once a day at this hour, every chat where our message is the last and the customer never replied moves to No Answer.")}
                >
                  <div className="flex gap-2">
                    <select className={`${inputCls} !w-32`} value={feed?.settings.no_answer_hour ?? 17} onChange={(e) => void saveSettings({ no_answer_hour: Number(e.target.value) })}>
                      {Array.from({ length: 24 }, (_, h) => (
                        <option key={h} value={h}>{`${h}:00`}</option>
                      ))}
                    </select>
                    <GhostButton disabled={busy === "noanswer"} onClick={() => void runNoAnswer()}>
                      {busy === "noanswer" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PhoneOff className="h-3.5 w-3.5" />} {t("شغّلها دلوقتي", "Run it now")}
                    </GhostButton>
                  </div>
                </Field>
              </div>
            </div>

            {/* Excel (every report). */}
            <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
              <p className="mb-3 flex items-center gap-2 text-xs font-extrabold text-slate-500">
                <Download className="h-4 w-4" /> {t(`تصدير إكسل — ${rangeLabel}`, `Excel export — ${rangeLabel}`)}
              </p>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ["agents", t("أداء الموظفين + يوم بيوم", "Agents + day by day"), Headphones],
                  ["transfers", t("تقرير التحويلات", "Transfers report"), ArrowLeftRight],
                  ["cases", t("كل الحالات", "All cases"), Inbox],
                  ["renewals", t("التجديدات", "Renewals"), CheckCircle2],
                ] as const).map(([k, label, I]) => (
                  <a key={k} href={exportUrl(k)} className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-3 text-xs font-extrabold text-slate-700 hover:bg-white">
                    <I className="h-4 w-4" style={{ color: "var(--mc-amber)" }} /> {label}
                  </a>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {newAgent && (
        <Modal title={t("موظف دعم جديد", "New support agent")} onClose={() => setNewAgent(false)} wide>
          <SupportTeamManager formOnly onChanged={() => void Promise.all([load(), refreshFeed()])} />
        </Modal>
      )}

      {ticketFor && (
        <Modal title={t("تحويل لصيانة", "Move to maintenance")} onClose={() => setTicketFor(null)}>
          <div className="space-y-3">
            <Field label={t("رقم تيكت الصيانة", "Maintenance ticket number")}>
              <input className={inputCls} dir="ltr" value={ticket} onChange={(e) => setTicket(e.target.value)} placeholder="HT00655" />
            </Field>
            {ticketErr && <p className="text-xs font-bold text-rose-600">{ticketErr}</p>}
            <PrimaryButton className="w-full" disabled={!ticket.trim() || busy === ticketFor} onClick={() => void decideMaintenance()}>
              <Wrench className="h-4 w-4" /> {t("حوّل لصيانة", "Move to maintenance")}
            </PrimaryButton>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Tile({ icon, label, value, sub, color }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: string; color?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: "var(--mc-amber-soft)", color: color || "var(--mc-amber)" }}>{icon}</div>
      <div className="mt-2.5 text-xl font-extrabold text-slate-900">{value}</div>
      <div className="text-xs font-bold text-slate-500">{label}</div>
      {sub && <div className="mt-0.5 text-[11px] font-semibold text-slate-400">{sub}</div>}
    </div>
  );
}
