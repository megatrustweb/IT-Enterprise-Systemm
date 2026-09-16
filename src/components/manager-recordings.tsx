"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Download, PhoneIncoming, PhoneOutgoing, Search } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Row = {
  uniqueid: string; calldate: string; agent_username: string; agent_name: string;
  agent_extension: string; direction: string; customer_number: string | null;
  billsec: number; disposition: string; recordingfile: string | null; hasRecording: boolean;
};
type AgentOpt = { username: string; name: string };
type Dept = "sanad" | "sales" | "support" | "all";
type Disp = "all" | "answered" | "no_answer" | "busy" | "failed" | "inbound";

const card = "rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.06)]";

function fmtDur(s: number) {
  s = Math.max(0, Math.round(s || 0));
  const m = Math.floor(s / 60), sec = s % 60;
  return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
}

export function ManagerRecordings() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [dept, setDept] = useState<Dept>("sanad");
  const [agent, setAgent] = useState("");
  const [number, setNumber] = useState("");
  const [disposition, setDisposition] = useState<Disp>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [agents, setAgents] = useState<AgentOpt[]>([]);
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ dept, disposition });
      if (agent) p.set("agent", agent);
      if (number) p.set("number", number);
      if (from) p.set("from", `${from}T00:00:00.000Z`);
      if (to) p.set("to", `${to}T23:59:59.999Z`);
      const res = await fetch(`/api/call-center/manager/recordings?${p.toString()}`, { cache: "no-store" });
      const j = await res.json();
      if (j.ok) { setRows(j.rows as Row[]); setAgents(j.agents as AgentOpt[]); }
    } catch { /* ignore */ } finally { setLoading(false); }
  }, [dept, agent, number, disposition, from, to]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setAgent(""); }, [dept]);

  // Technical Support is a SEPARATE department from the Call Center — hidden here.
  const depts: Array<[Dept, string]> = [
    ["sanad", t("سند", "Sanad")], ["sales", t("مبيعات الكول سنتر", "Sales")],
    ["all", t("الكل", "All")],
  ];
  const disps: Array<[Disp, string]> = [
    ["all", t("الكل", "All")], ["answered", t("مُجابة", "Answered")], ["no_answer", t("لم يُرد", "No answer")],
    ["busy", t("مشغول", "Busy")], ["failed", t("فاشلة", "Failed")], ["inbound", t("واردة", "Inbound")],
  ];

  const exportCsv = useMemo(() => () => {
    const header = ["date", "agent", "extension", "direction", "number", "talk_seconds", "disposition"];
    const esc = (s: string) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    const lines = [header.join(",")].concat(rows.map((r) =>
      [esc(r.calldate), esc(r.agent_name), r.agent_extension, r.direction, esc(r.customer_number || ""), r.billsec, esc(r.disposition)].join(",")));
    const blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const u = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = u; a.download = `calls-${dept}-${agent || "all"}.csv`; a.click(); URL.revokeObjectURL(u);
  }, [rows, dept, agent]);

  const dispLabel = (r: Row) => r.disposition === "ANSWERED" ? t("مُجابة", "Answered")
    : r.disposition === "NO ANSWER" ? t("لم يُرد", "No answer")
    : r.disposition === "BUSY" ? t("مشغول", "Busy") : t("فاشلة", "Failed");

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* Department tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {depts.map(([v, l]) => (
            <button key={v} onClick={() => setDept(v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-bold transition ${dept === v ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>{l}</button>
          ))}
        </div>
        <button onClick={() => void load()} disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {t("تحديث", "Refresh")}
        </button>
        <button onClick={exportCsv} disabled={!rows.length}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          <Download className="h-4 w-4" /> {t("تصدير التقرير", "Export report")}
        </button>
      </div>

      {/* Filters row */}
      <div className={`${card} flex flex-wrap items-end gap-3`}>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">{t("الوكيل", "Agent")}</label>
          <select value={agent} onChange={(e) => setAgent(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm min-w-[180px]">
            <option value="">{t("كل الوكلاء", "All agents")}</option>
            {agents.map((a) => <option key={a.username} value={a.username}>{a.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">{t("الحالة", "Result")}</label>
          <select value={disposition} onChange={(e) => setDisposition(e.target.value as Disp)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            {disps.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">{t("بحث برقم", "Search number")}</label>
          <div className="relative">
            <Search className="absolute top-2.5 start-2 h-4 w-4 text-slate-400" />
            <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="0100…" inputMode="tel"
              className="rounded-lg border border-slate-200 ps-8 pe-3 py-2 text-sm min-w-[160px]" dir="ltr" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">{t("من", "From")}</label>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">{t("إلى", "To")}</label>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-slate-200 px-2 py-2 text-sm" />
        </div>
      </div>

      {/* Results */}
      <div className={card}>
        <div className="mb-2 text-sm text-slate-500">{rows.length} {t("مكالمة", "calls")}</div>
        <div className="max-h-[32rem] overflow-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="px-3 py-2 text-start">{t("الوقت", "Time")}</th>
                <th className="px-3 py-2 text-start">{t("الوكيل", "Agent")}</th>
                <th className="px-3 py-2">{t("الاتجاه", "Dir")}</th>
                <th className="px-3 py-2 text-start">{t("الرقم", "Number")}</th>
                <th className="px-3 py-2">{t("المدة", "Talk")}</th>
                <th className="px-3 py-2">{t("الحالة", "Result")}</th>
                <th className="px-3 py-2">{t("تسجيل", "Rec")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = r.calldate ? new Date(r.calldate) : null;
                const when = d ? `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : "—";
                const ans = r.disposition === "ANSWERED";
                const inbound = r.direction === "in";
                const isOpen = playing === r.uniqueid;
                return (
                  <>
                    <tr key={r.uniqueid} className="border-b border-slate-100 hover:bg-slate-50/60">
                      <td className="px-3 py-1.5 text-start font-mono text-xs text-slate-500" dir="ltr">{when}</td>
                      <td className="px-3 py-1.5 text-start text-slate-700">{r.agent_name} <span className="text-xs text-slate-400">· {r.agent_extension}</span></td>
                      <td className="px-3 py-1.5 text-center">{inbound ? <PhoneIncoming className="mx-auto h-3.5 w-3.5 text-sky-600" /> : <PhoneOutgoing className="mx-auto h-3.5 w-3.5 text-violet-600" />}</td>
                      <td className="px-3 py-1.5 text-start font-mono text-xs text-slate-600" dir="ltr">{r.customer_number || t("وارد (طابور)", "inbound (queue)")}</td>
                      <td className="px-3 py-1.5 text-center text-slate-600">{r.billsec > 0 ? fmtDur(r.billsec) : "—"}</td>
                      <td className="px-3 py-1.5 text-center">
                        <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${ans ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"}`}>{dispLabel(r)}</span>
                      </td>
                      <td className="px-3 py-1.5 text-center">
                        {r.hasRecording ? (
                          <button onClick={() => setPlaying(isOpen ? "" : r.uniqueid)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-emerald-700">
                            {isOpen ? t("إغلاق", "Close") : "▶"}
                          </button>
                        ) : <span className="text-xs text-slate-300">—</span>}
                      </td>
                    </tr>
                    {isOpen && r.recordingfile && (
                      <tr key={`${r.uniqueid}-a`}>
                        <td colSpan={7} className="px-3 pb-2">
                          <audio className="w-full" controls autoPlay preload="none"
                            src={`/api/call-center/manager/recordings/audio?file=${encodeURIComponent(r.recordingfile)}`} />
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">{t("لا توجد نتائج", "No results")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
