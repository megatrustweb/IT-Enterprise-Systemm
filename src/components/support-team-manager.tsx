"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, BarChart3, Copy, Download, Loader2, MessageSquare, PhoneCall, PhoneIncoming, PhoneOutgoing, Plus, Search, ShieldCheck, UserPlus, Users, Volume2, X } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type SupportAgent = {
  username: string;
  full_name: string | null;
  display_name?: string | null;
  email: string | null;
  sip_extension: string | null;
  status: string | null;
  role?: string | null;
};

type Me = { role: string | null; team: string | null; agentRole: string | null };

/**
 * Support Team management — the control panel for the Birdie Tech Support section.
 * Visible ONLY to the general admin and the support manager. From here they create
 * support agents (auto-wired to team birdie_support: the support inbox + login),
 * with an optional SIP extension for Saudi calls.
 */
export function SupportTeamManager({ embedded = false, formOnly = false, onChanged }: { embedded?: boolean; formOnly?: boolean; onChanged?: () => void } = {}) {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [me, setMe] = useState<Me | null>(null);
  const [agents, setAgents] = useState<SupportAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [ext, setExt] = useState("");
  // HR name directory for the autocomplete. Picking an existing name links to
  // that employee (selectedUsername); typing a new one leaves it null so the
  // API registers the person in HR on create.
  const [hrEmployees, setHrEmployees] = useState<Array<{ id: string | number; full_name: string; username: string | null; email: string | null }>>([]);
  const [selectedUsername, setSelectedUsername] = useState<string | null>(null);
  const [nameFocused, setNameFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{
    username: string;
    password: string;
    sip_extension?: string | null;
    sip_secret?: string | null;
    pbx?: { ok: boolean; ext?: string; created?: boolean; tested?: boolean; media_encryption?: string; error?: string } | null;
  } | null>(null);

  const [reportsOpen, setReportsOpen] = useState(false);
  const [reports, setReports] = useState<{
    totals: { conversations: number; unread: number; unassigned: number };
    agents: Array<{ username: string; name: string; ext: string | null; status: string | null; assigned: number; sent: number }>;
  } | null>(null);
  const [loadingReports, setLoadingReports] = useState(false);

  type Recording = {
    id: string;
    agent_name: string;
    extension: string;
    direction: "outbound" | "inbound";
    number: string;
    startedAt: string | null;
    durationSeconds: number;
    audioUrl: string | null;
    downloadUrl: string | null;
  };
  const todayStr = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  const [recOpen, setRecOpen] = useState(false);
  const [recDate, setRecDate] = useState(todayStr());
  const [recNumber, setRecNumber] = useState("");
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const [loadingRec, setLoadingRec] = useState(false);

  async function loadReports() {
    setLoadingReports(true);
    try {
      const res = await fetch("/api/support/reports", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) setReports({ totals: json.totals, agents: json.agents });
    } catch {
      /* ignore */
    } finally {
      setLoadingReports(false);
    }
  }

  async function loadRecordings() {
    setLoadingRec(true);
    try {
      const qs = new URLSearchParams({ date: recDate });
      if (recNumber.trim()) qs.set("number", recNumber.replace(/\D/g, ""));
      const res = await fetch(`/api/support/recordings?${qs.toString()}`, { cache: "no-store" });
      const json = await res.json();
      setRecordings(json.ok ? json.recordings || [] : []);
    } catch {
      setRecordings([]);
    } finally {
      setLoadingRec(false);
    }
  }

  useEffect(() => {
    fetch("/api/auth/session", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setMe(j.authenticated ? { role: j.role ?? null, team: j.team ?? null, agentRole: j.agentRole ?? null } : null))
      .catch(() => setMe(null));
  }, []);

  const canManage =
    me?.role === "admin" ||
    (me?.team === "birdie_support" && (me?.role === "manager" || me?.agentRole === "manager" || me?.agentRole === "supervisor"));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/call-center/agents?team=birdie_support", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) setAgents(json.agents || []);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canManage) void load();
  }, [canManage, load]);

  // Pull the HR name directory once for the autocomplete.
  useEffect(() => {
    if (!canManage) return;
    fetch("/api/employees", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setHrEmployees(Array.isArray(j.employees) ? j.employees : []))
      .catch(() => setHrEmployees([]));
  }, [canManage]);

  function pickEmployee(emp: { full_name: string; username: string | null; email: string | null }) {
    setFullName(emp.full_name);
    setSelectedUsername(emp.username || null);
    if (emp.email) setEmail(emp.email);
    setNameFocused(false);
  }

  // Suggestions: match the typed name against HR, hide an exact single match.
  const nameQuery = fullName.trim().toLowerCase();
  const nameSuggestions = nameQuery
    ? hrEmployees
        .filter((e) => e.full_name.toLowerCase().includes(nameQuery))
        .filter((e) => e.full_name.toLowerCase() !== nameQuery)
        .slice(0, 8)
    : [];

  async function createAgent() {
    if (!fullName.trim()) {
      setError(t("الاسم مطلوب", "Name is required"));
      return;
    }
    // A brand-new name (not linked to an existing HR employee) needs a Gmail to
    // derive its login username. An existing employee is matched by username.
    if (!selectedUsername && !email.trim()) {
      setError(t("لازم إيميل للاسم الجديد (اختَر اسم موجود أو اكتب الإيميل)", "A new name needs an email (pick an existing name or type the email)"));
      return;
    }
    setSaving(true);
    setError("");
    setCreated(null);
    try {
      const res = await fetch("/api/call-center/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim() || undefined,
          username: selectedUsername || undefined,
          team: "birdie_support",
          region: "ksa",
          sip_extension: ext.trim() || undefined,
          role: "agent",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.message || t("فشل إنشاء الأيجنت", "Failed to create agent"));
        return;
      }
      setCreated(json.credentials ? { ...json.credentials, pbx: json.pbx ?? null } : null);
      onChanged?.();
      setFullName("");
      setEmail("");
      setExt("");
      setSelectedUsername(null);
      await load();
      // refresh the HR directory so a newly-registered name shows up next time
      fetch("/api/employees", { cache: "no-store" })
        .then((r) => r.json())
        .then((j) => setHrEmployees(Array.isArray(j.employees) ? j.employees : []))
        .catch(() => {});
    } catch {
      setError(t("خطأ في الاتصال", "Connection error"));
    } finally {
      setSaving(false);
    }
  }

  // Not authorized → render nothing (the section still shows the inbox below).
  if (me && !canManage) return null;
  if (!me) return null;

  return (
    <section
      className={formOnly ? "" : embedded ? "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm" : "rounded-3xl border border-emerald-200 bg-white p-5 shadow-[0_18px_42px_rgba(15,23,42,0.07)]"}
      dir={isAr ? "rtl" : "ltr"}
    >
      {!formOnly && (
      <div className="flex items-center justify-between gap-3">
        {embedded ? (
          <p className="flex items-center gap-2 text-xs font-extrabold text-slate-500">
            <Users className="h-4 w-4" />
            {t(`إدارة الفريق — ${agents.length} موظفين`, `Team — ${agents.length} people`)}
          </p>
        ) : (
        <div className="flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-black text-slate-900">{t("إدارة فريق الدعم", "Support Team Management")}</h2>
            <p className="text-xs font-semibold text-slate-500">
              {t("للمدير والأدمن فقط — أنشئ وتابع أيجنت الدعم", "Manager & admin only — create and manage support agents")}
            </p>
          </div>
        </div>
        )}
        <div className="flex items-center gap-2">
          <button
            onClick={() => { const n = !recOpen; setRecOpen(n); if (n && !recordings) void loadRecordings(); }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-700 transition hover:border-emerald-300 hover:text-emerald-700"
          >
            <Volume2 className="h-4 w-4" />{t("التسجيلات", "Recordings")}
          </button>
          {!embedded && (
          <button
            onClick={() => { const n = !reportsOpen; setReportsOpen(n); if (n && !reports) void loadReports(); }}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-black text-slate-700 transition hover:border-emerald-300 hover:text-emerald-700"
          >
            <BarChart3 className="h-4 w-4" />{t("التقارير", "Reports")}
          </button>
          )}
          <button
            onClick={() => { setOpen((v) => !v); setCreated(null); setError(""); }}
            className={embedded ? "inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-black transition" : "inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-black text-white transition hover:bg-emerald-700"}
            style={embedded ? { background: "var(--mc-amber-fill, #D99A3D)", color: "var(--mc-ink, #1E1822)" } : undefined}
          >
            {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {open ? t("إغلاق", "Close") : embedded ? t("موظف جديد", "New agent") : t("أيجنت جديد", "New agent")}
          </button>
        </div>
      </div>

      )}

      {/* Recordings — manager listens to the team's calls from the PBX */}
      {recOpen && !formOnly && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-slate-500">{t("التاريخ", "Date")}</span>
              <input type="date" value={recDate} onChange={(e) => setRecDate(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800 outline-none focus:border-emerald-400" />
            </label>
            <label className="block flex-1 min-w-[160px]">
              <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-slate-500">{t("بحث برقم", "Search by number")}</span>
              <input value={recNumber} onChange={(e) => setRecNumber(e.target.value.replace(/[^\d]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter") void loadRecordings(); }} placeholder="05xxxxxxxx" dir="ltr" className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-800 outline-none focus:border-emerald-400" />
            </label>
            <button onClick={() => void loadRecordings()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-black text-white transition hover:bg-emerald-700">
              <Search className="h-4 w-4" />{t("بحث", "Search")}
            </button>
          </div>

          <div className="mt-3">
            {loadingRec ? (
              <div className="flex h-24 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
            ) : !recordings || recordings.length === 0 ? (
              <p className="flex h-20 items-center justify-center text-xs font-bold text-slate-400">{t("لا توجد تسجيلات في اليوم/الرقم ده", "No recordings for this date/number")}</p>
            ) : (
              <div className="max-h-[28rem] space-y-2 overflow-y-auto">
                {recordings.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${r.direction === "inbound" ? "bg-sky-100 text-sky-700" : "bg-emerald-100 text-emerald-700"}`}>
                        {r.direction === "inbound" ? <PhoneIncoming className="h-3.5 w-3.5" /> : <PhoneOutgoing className="h-3.5 w-3.5" />}
                      </span>
                      <span className="font-mono text-sm font-black text-slate-800" dir="ltr">{r.number || "—"}</span>
                      <span className="text-xs font-bold text-slate-500">· {r.agent_name}</span>
                      <span className="text-[11px] font-semibold text-slate-400">· {r.startedAt ? r.startedAt.slice(11, 16) : ""} · {Math.floor(r.durationSeconds / 60)}:{String(r.durationSeconds % 60).padStart(2, "0")}</span>
                      {r.downloadUrl && (
                        <a href={r.downloadUrl} target="_blank" rel="noreferrer" className="ms-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-bold text-slate-500 hover:border-emerald-300 hover:text-emerald-700">
                          <Download className="h-3 w-3" />{t("تحميل", "Download")}
                        </a>
                      )}
                    </div>
                    {r.audioUrl && (
                      <audio controls preload="none" src={r.audioUrl} className="mt-2 h-9 w-full">
                        {t("متصفحك لا يدعم تشغيل الصوت", "Your browser does not support audio playback")}
                      </audio>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="mt-2 text-[11px] font-semibold text-slate-400">{t("التسجيلات من سنترال الدعم مباشرة — لكل أيجنتس الفريق.", "Recordings come straight from the support PBX — for the whole team.")}</p>
        </div>
      )}

      {/* Reports — totals + per-agent performance */}
      {reportsOpen && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          {loadingReports || !reports ? (
            <div className="flex h-20 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: t("محادثات", "Conversations"), value: reports.totals.conversations, cls: "text-slate-900" },
                  { label: t("غير مقروءة", "Unread"), value: reports.totals.unread, cls: "text-amber-600" },
                  { label: t("غير معيّنة", "Unassigned"), value: reports.totals.unassigned, cls: "text-rose-600" },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl border border-slate-200 bg-white p-3 text-center">
                    <p className={`text-2xl font-black ${s.cls}`} style={{ fontVariantNumeric: "tabular-nums" }}>{s.value}</p>
                    <p className="mt-0.5 text-[11px] font-bold text-slate-500">{s.label}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-start text-sm">
                  <thead>
                    <tr className="text-[11px] font-black uppercase tracking-wide text-slate-400">
                      <th className="px-3 py-2 text-start">{t("الأيجنت", "Agent")}</th>
                      <th className="px-3 py-2 text-center">{t("محادثاته", "Assigned")}</th>
                      <th className="px-3 py-2 text-center">{t("رسائل مرسلة", "Sent")}</th>
                      <th className="px-3 py-2 text-center">{t("اكستنشن", "Ext")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.agents.map((a) => (
                      <tr key={a.username} className="border-t border-slate-100">
                        <td className="px-3 py-2.5 font-bold text-slate-900">{a.name}</td>
                        <td className="px-3 py-2.5 text-center font-black text-emerald-700" style={{ fontVariantNumeric: "tabular-nums" }}>{a.assigned}</td>
                        <td className="px-3 py-2.5 text-center font-bold text-slate-700" style={{ fontVariantNumeric: "tabular-nums" }}>{a.sent}</td>
                        <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-500">{a.ext || "—"}</td>
                      </tr>
                    ))}
                    {reports.agents.length === 0 && (
                      <tr><td colSpan={4} className="px-3 py-4 text-center text-xs font-bold text-slate-400">{t("لا يوجد أيجنت", "No agents")}</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-400">
                <MessageSquare className="h-3 w-3" />{t("الأرقام على خط الدعم (بيردي) فقط.", "Figures are for the support (Birdie) line only.")}
              </p>
            </>
          )}
        </div>
      )}

      {(open || formOnly) && (
        <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="relative block">
              <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-slate-500">
                {t("الاسم الكامل (من الموارد البشرية)", "Full name (from HR)")}
              </span>
              <input
                value={fullName}
                onChange={(e) => { setFullName(e.target.value); setSelectedUsername(null); }}
                onFocus={() => setNameFocused(true)}
                onBlur={() => window.setTimeout(() => setNameFocused(false), 150)}
                placeholder={t("اكتب أو اختر من الأسماء", "Type or pick a name")}
                autoComplete="off"
                className={inputCls}
              />
              {selectedUsername && (
                <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-black text-emerald-600">
                  <BadgeCheck className="h-3 w-3" />{t("مربوط بموظف موجود", "linked to existing employee")} · {selectedUsername}
                </span>
              )}
              {nameFocused && nameSuggestions.length > 0 && (
                <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                  {nameSuggestions.map((emp) => (
                    <button
                      key={String(emp.id)}
                      type="button"
                      onMouseDown={(e) => { e.preventDefault(); pickEmployee(emp); }}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm hover:bg-emerald-50"
                    >
                      <span className="truncate font-bold text-slate-800">{emp.full_name}</span>
                      {emp.username && <span className="shrink-0 font-mono text-[11px] text-slate-400" dir="ltr">{emp.username}</span>}
                    </button>
                  ))}
                  {nameQuery && (
                    <p className="border-t border-slate-100 px-3 py-1.5 text-[10px] font-semibold text-slate-400">
                      {t("مش لاقي الاسم؟ كمّل كتابته وهيتسجّل جديد في الموارد البشرية", "Not listed? Keep typing — it will be registered as new in HR")}
                    </p>
                  )}
                </div>
              )}
            </div>
            <label className="block">
              <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-slate-500">{t("الإيميل (Gmail)", "Email (Gmail)")}</span>
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="megatrust1234@gmail.com" dir="ltr" className={`${inputCls} font-mono`} />
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-slate-500">{t("اكستنشن (اختياري — للمكالمات)", "Extension (optional — for calls)")}</span>
              <input value={ext} onChange={(e) => setExt(e.target.value.replace(/\D/g, ""))} placeholder="70" dir="ltr" className={`${inputCls} font-mono`} />
            </label>
          </div>
          {error && <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>}
          {created && (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="flex items-center gap-2 text-sm font-black text-emerald-800"><BadgeCheck className="h-4 w-4" />{t("اتعمل الأيجنت! سلّمه البيانات دي:", "Agent created! Hand over these credentials:")}</p>
              <div className="mt-2 flex flex-wrap gap-2 font-mono text-sm" dir="ltr">
                <button onClick={() => navigator.clipboard?.writeText(created.username)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100">
                  <Copy className="h-3.5 w-3.5" />{created.username}
                </button>
                <button onClick={() => navigator.clipboard?.writeText(created.password)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100">
                  <Copy className="h-3.5 w-3.5" />{created.password}
                </button>
                {created.sip_extension && (
                  <button onClick={() => navigator.clipboard?.writeText(String(created.sip_extension))} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 font-bold text-emerald-800 hover:bg-emerald-100">
                    <Copy className="h-3.5 w-3.5" />ext {created.sip_extension}
                    {created.sip_secret ? ` / ${created.sip_secret}` : ""}
                  </button>
                )}
              </div>
              {created.sip_extension && (
                <div className="mt-2 flex items-center gap-2 text-xs font-bold" dir={isAr ? "rtl" : "ltr"}>
                  {created.pbx?.ok && created.pbx?.tested ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-100 px-2.5 py-1 text-emerald-800">
                      <PhoneCall className="h-3.5 w-3.5" />
                      {t(`الاكستنشن ${created.pbx.ext} اتعمل واتفعّل على السنترال (تشفير ${created.pbx.media_encryption})`, `Extension ${created.pbx.ext} created & live on the PBX (${created.pbx.media_encryption})`)}
                    </span>
                  ) : created.pbx?.error === "exists" ? (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-100 px-2.5 py-1 text-amber-800">
                      <PhoneCall className="h-3.5 w-3.5" />
                      {t(`الاكستنشن ${created.pbx.ext} موجود بالفعل على السنترال`, `Extension ${created.pbx.ext} already exists on the PBX`)}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-100 px-2.5 py-1 text-rose-800">
                      <PhoneCall className="h-3.5 w-3.5" />
                      {t(`لم يتم إنشاء الاكستنشن على السنترال تلقائياً${created.pbx?.error ? ` (${created.pbx.error})` : ""} — راجعه يدوياً`, `PBX extension was not auto-created${created.pbx?.error ? ` (${created.pbx.error})` : ""} — create it manually`)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
          <button onClick={() => void createAgent()} disabled={saving} className={embedded || formOnly ? "mt-3 inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-black transition disabled:opacity-50" : "mt-3 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-black text-white transition hover:bg-emerald-700 disabled:opacity-50"} style={embedded || formOnly ? { background: "var(--mc-amber-fill, #D99A3D)", color: "var(--mc-ink, #1E1822)" } : undefined}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {t("إنشاء أيجنت الدعم", "Create support agent")}
          </button>
          <p className="mt-2 text-[11px] font-semibold text-slate-400">
            {t("اليوزر بيتولّد من الإيميل تلقائياً، والباسورد الافتراضي megatrust2026. الأيجنت بيتربط فوراً بصندوق الدعم.", "Username is derived from the email; default password is megatrust2026. The agent is wired to the support inbox instantly.")}
          </p>
        </div>
      )}

      {/* Support agents list (the manager dashboard's team table replaces it when embedded) */}
      {!embedded && (
      <div className="mt-4">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-slate-500">
          <Users className="h-3.5 w-3.5" />{t(`فريق الدعم (${agents.length})`, `Support team (${agents.length})`)}
        </p>
        {loading ? (
          <div className="flex h-16 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin text-emerald-600" /></div>
        ) : agents.length === 0 ? (
          <p className="rounded-lg bg-slate-50 px-3 py-3 text-center text-xs font-bold text-slate-400">{t("لا يوجد أيجنت دعم بعد", "No support agents yet")}</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {agents.map((a) => (
              <div key={a.username} className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-sm font-black text-emerald-700">
                  {(a.full_name || a.display_name || a.username).slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900">{a.full_name || a.display_name || a.username}</p>
                  <p className="truncate font-mono text-[11px] text-slate-400" dir="ltr">{a.username}{a.sip_extension ? ` · ext ${a.sip_extension}` : ""}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${a.status === "active" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {a.status === "active" ? t("نشط", "Active") : t("موقوف", "Off")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </section>
  );
}

const inputCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-emerald-400";
