"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeDollarSign, CheckCircle2, Loader2, RefreshCw, Target, TrendingUp,
  UploadCloud, UserPlus, Users, Zap,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Moderator = { username: string; name: string };
type Report = {
  totals: { amount: number; deals: number; currency: string };
  byModerator: { name: string; amount: number; deals: number }[];
  byProduct: { product: string; amount: number; deals: number }[];
  byBrand: { brand: string; amount: number; deals: number }[];
};
type TargetRow = {
  username: string; name: string; target: number; rate: number;
  achieved: number; commission: number; attainmentPct: number | null;
};

const card = "rounded-2xl border border-slate-200/80 bg-white/90 p-5 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur";

export function ModerationManagerPanel() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [isManager, setIsManager] = useState(false);
  const [moderators, setModerators] = useState<Moderator[]>([]);

  const loadModerators = useCallback(async () => {
    try {
      const r = await fetch("/api/moderation/agents");
      const j = await r.json();
      if (j.ok) setModerators((j.moderators || []).map((m: { username: string; name: string }) => ({ username: m.username, name: m.name })));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    const role = (localStorage.getItem("user_role") || "").toLowerCase();
    const title = (localStorage.getItem("ops_matrix_display_title") || "").toLowerCase();
    setIsManager(role === "admin" || title.includes("manager") || title.includes("مدير"));
    void loadModerators();
  }, [loadModerators]);

  // ---- create moderator ----
  const [mName, setMName] = useState("");
  const [mEmail, setMEmail] = useState("");
  const [mBrand, setMBrand] = useState("birdie");
  const [mCreating, setMCreating] = useState(false);
  const [mResult, setMResult] = useState<{ username?: string; password?: string; error?: string } | null>(null);

  async function createModerator() {
    if (!mName.trim() || !mEmail.trim()) { setMResult({ error: t("اكتب الاسم والإيميل", "Enter name and email") }); return; }
    setMCreating(true); setMResult(null);
    try {
      const r = await fetch("/api/moderation/agents", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ full_name: mName, email: mEmail, brand: mBrand }),
      });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "failed");
      setMResult({ username: j.username, password: j.password });
      setMName(""); setMEmail("");
      await loadModerators();
    } catch (e) {
      setMResult({ error: e instanceof Error ? e.message : t("فشل", "Failed") });
    } finally { setMCreating(false); }
  }

  // ---- single lead ----
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [assignTo, setAssignTo] = useState("auto");
  const [creating, setCreating] = useState(false);
  const [leadMsg, setLeadMsg] = useState("");

  async function createLead() {
    if (!phone.replace(/\D/g, "")) { setLeadMsg(t("اكتب رقم الواتساب", "Enter a WhatsApp number")); return; }
    setCreating(true); setLeadMsg("");
    try {
      const res = await fetch("/api/moderation/lead", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, name, agentUsername: assignTo }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      setLeadMsg(t(`✅ اتوزّع على ${json.assignedTo || "موديريتور"}`, `✅ Assigned to ${json.assignedTo || "moderator"}`));
      setName(""); setPhone("");
      window.setTimeout(() => setLeadMsg(""), 5000);
    } catch (e) { setLeadMsg(e instanceof Error ? e.message : t("فشل", "Failed")); }
    finally { setCreating(false); }
  }

  // ---- bulk upload ----
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<{ text: string; dist?: Record<string, number>; ok: boolean } | null>(null);

  async function uploadBulk(file: File) {
    setUploading(true); setBulkMsg(null);
    try {
      const fd = new FormData(); fd.append("file", file);
      const r = await fetch("/api/moderation/leads/bulk", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok || !j.ok) throw new Error(j.error || "failed");
      setBulkMsg({ ok: true, text: t(`تم رفع وتوزيع ${j.created} ليد بالتساوي`, `Uploaded & distributed ${j.created} leads`), dist: j.distribution });
    } catch (e) {
      setBulkMsg({ ok: false, text: e instanceof Error ? e.message : t("فشل الرفع", "Upload failed") });
    } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  // ---- report ----
  const [period, setPeriod] = useState<"today" | "month" | "all">("month");
  const [report, setReport] = useState<Report | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const loadReport = useCallback(async () => {
    setLoadingReport(true);
    try {
      const res = await fetch(`/api/moderation/report?period=${period}`);
      const json = await res.json();
      if (json.ok) setReport(json as Report);
    } catch { /* ignore */ } finally { setLoadingReport(false); }
  }, [period]);

  // ---- targets ----
  const [targets, setTargets] = useState<TargetRow[]>([]);
  const [savingTarget, setSavingTarget] = useState("");
  const loadTargets = useCallback(async () => {
    try {
      const res = await fetch("/api/moderation/targets");
      const json = await res.json();
      if (json.ok) setTargets(json.rows as TargetRow[]);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { if (isManager) { void loadReport(); void loadTargets(); } }, [isManager, loadReport, loadTargets]);

  async function saveTarget(row: TargetRow, target: number, rate: number) {
    setSavingTarget(row.username);
    try {
      const res = await fetch("/api/moderation/targets", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: row.username, target, rate }),
      });
      const json = await res.json();
      if (json.ok) setTargets(json.rows as TargetRow[]);
    } catch { /* ignore */ } finally { setSavingTarget(""); }
  }

  if (!isManager) return null;
  const cur = report?.totals.currency || "SAR";

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      {/* headline stat */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 p-5 text-white shadow-lg">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-violet-100"><TrendingUp className="h-4 w-4" />{t("مبيعات الشهر", "Month sales")}</div>
          <div className="mt-2 text-3xl font-black">{(report?.totals.amount || 0).toLocaleString()} <span className="text-lg">{cur}</span></div>
          <div className="mt-1 text-xs font-bold text-violet-100">{report?.totals.deals || 0} {t("صفقة", "deals")}</div>
        </div>
        <div className="rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 p-5 text-white shadow-lg">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-emerald-100"><Users className="h-4 w-4" />{t("الموديريتورون", "Moderators")}</div>
          <div className="mt-2 text-3xl font-black">{moderators.length}</div>
          <div className="mt-1 text-xs font-bold text-emerald-100">{t("فريق المبيعات النشط", "active sales team")}</div>
        </div>
        <div className="rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 p-5 text-white shadow-lg">
          <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-amber-100"><BadgeDollarSign className="h-4 w-4" />{t("إجمالي العمولات", "Total commissions")}</div>
          <div className="mt-2 text-3xl font-black">{targets.reduce((s, r) => s + r.commission, 0).toLocaleString()} <span className="text-lg">{cur}</span></div>
          <div className="mt-1 text-xs font-bold text-amber-100">{t("هذا الشهر", "this month")}</div>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* create moderator */}
        <section className={card}>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-violet-800"><UserPlus className="h-4 w-4" />{t("إضافة موديريتور جديد", "Add a moderator")}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <input value={mName} onChange={(e) => setMName(e.target.value)} placeholder={t("الاسم الكامل", "Full name")} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-violet-400" />
            <input value={mEmail} onChange={(e) => setMEmail(e.target.value)} dir="ltr" placeholder="megatrust1234@gmail.com" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-violet-400" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <select value={mBrand} onChange={(e) => setMBrand(e.target.value)} className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold outline-none focus:border-violet-400">
              <option value="birdie">Birdie</option>
              <option value="melsya">Melsya</option>
            </select>
            <button onClick={() => void createModerator()} disabled={mCreating} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-l from-violet-600 to-indigo-600 px-4 py-2 text-sm font-black text-white shadow hover:opacity-95 disabled:opacity-50">
              {mCreating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}{t("إنشاء", "Create")}
            </button>
          </div>
          {mResult?.error && <p className="mt-2 text-xs font-bold text-rose-600">{mResult.error}</p>}
          {mResult?.username && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div className="font-bold text-emerald-800">
                {t("تم الإنشاء + ربطه بأودو تلقائيًا.", "Created & auto-linked to Odoo.")}<br />
                <span dir="ltr">{t("المستخدم", "User")}: <b>{mResult.username}</b> · {t("الباسورد", "Password")}: <b>{mResult.password}</b></span>
              </div>
            </div>
          )}
          <p className="mt-2 text-[11px] font-medium text-slate-400">{t("بدون تحويلة SIP — يُنشأ له حساب دخول + مندوب مبيعات في أودو على فريق المودريشن.", "No SIP extension — a login + an Odoo salesperson on the Moderation team are created.")}</p>
        </section>

        {/* bulk upload */}
        <section className={card}>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-indigo-800"><UploadCloud className="h-4 w-4" />{t("رفع ليدز من إكسل (توزيع متساوي)", "Bulk-upload leads (equal split)")}</h3>
          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/50 px-4 py-6 text-center transition hover:border-indigo-300 hover:bg-indigo-50">
            <UploadCloud className="h-7 w-7 text-indigo-400" />
            <span className="text-sm font-black text-indigo-700">{uploading ? t("جارٍ الرفع والتوزيع…", "Uploading…") : t("اختر ملف .xlsx أو .csv", "Choose .xlsx or .csv")}</span>
            <span className="text-[11px] font-medium text-slate-400">{t("عمود للاسم وعمود للرقم — يتوزّعوا بالتساوي على الموديريتورين", "A name column + a phone column — split equally across moderators")}</span>
            <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" disabled={uploading}
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadBulk(f); }} />
          </label>
          {bulkMsg && (
            <div className={`mt-3 rounded-xl border px-3 py-2 text-xs font-bold ${bulkMsg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"}`}>
              {bulkMsg.text}
              {bulkMsg.dist && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {Object.entries(bulkMsg.dist).map(([n, c]) => (
                    <span key={n} className="rounded-full bg-white px-2 py-0.5 text-[11px] font-black text-emerald-700">{n}: {c}</span>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* single lead */}
        <section className={card}>
          <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-violet-800"><Zap className="h-4 w-4" />{t("إضافة ليد فردي", "Add a single lead")}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("اسم العميل", "Customer name")} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-violet-400" />
            <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ""))} dir="ltr" placeholder={t("رقم الواتساب (بمفتاح الدولة)", "WhatsApp number")} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-violet-400" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold outline-none focus:border-violet-400">
              <option value="auto">{t("⚡ توزيع تلقائي بالتساوي", "⚡ Auto-distribute (equal)")}</option>
              {moderators.map((m) => (<option key={m.username} value={m.username}>{m.name}</option>))}
            </select>
            <button onClick={() => void createLead()} disabled={creating} className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 text-sm font-black text-white hover:bg-violet-700 disabled:opacity-50">
              {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}{t("إضافة", "Add")}
            </button>
          </div>
          {leadMsg && <p className="mt-2 text-xs font-bold text-violet-700">{leadMsg}</p>}
        </section>

        {/* report */}
        <section className={card}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-black text-emerald-800"><BadgeDollarSign className="h-4 w-4" />{t("تقرير المبيعات", "Sales report")}</h3>
            <div className="flex items-center gap-1">
              <select value={period} onChange={(e) => setPeriod(e.target.value as "today" | "month" | "all")} className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold outline-none">
                <option value="today">{t("اليوم", "Today")}</option>
                <option value="month">{t("الشهر", "Month")}</option>
                <option value="all">{t("الكل", "All")}</option>
              </select>
              <button onClick={() => void loadReport()} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><RefreshCw className={`h-4 w-4 ${loadingReport ? "animate-spin" : ""}`} /></button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {([
              [t("الموديريتور", "Moderator"), (report?.byModerator || []).map((m) => ({ label: m.name, val: m.amount, deals: m.deals }))],
              [t("المنتج", "Product"), (report?.byProduct || []).map((p) => ({ label: p.product, val: p.amount, deals: p.deals }))],
              [t("البراند", "Brand"), (report?.byBrand || []).map((b) => ({ label: b.brand, val: b.amount, deals: b.deals }))],
            ] as [string, { label: string; val: number; deals: number }[]][]).map(([title, items], i) => (
              <div key={i}>
                <p className="mb-1 text-[11px] font-black text-slate-500">{title}</p>
                {items.length === 0 ? <p className="text-xs text-slate-400">{t("لا يوجد", "None")}</p> : (
                  <ul className="space-y-1">
                    {items.map((it, j) => (
                      <li key={j} className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-xs">
                        <span className="truncate font-bold text-slate-700">{it.label}</span>
                        <span className="shrink-0 font-black text-emerald-700">{it.val.toLocaleString()} ({it.deals})</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* targets */}
      <section className={card}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-amber-800"><Target className="h-4 w-4" />{t("الأهداف والعمولات (هذا الشهر)", "Targets & commissions (this month)")}</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse text-xs">
            <thead>
              <tr className="text-slate-500">
                <th className="p-2 text-start font-black">{t("الموديريتور", "Moderator")}</th>
                <th className="p-2 text-start font-black">{t("الهدف الشهري", "Monthly target")}</th>
                <th className="p-2 text-start font-black">{t("العمولة %", "Commission %")}</th>
                <th className="p-2 text-start font-black">{t("المحقق", "Achieved")}</th>
                <th className="p-2 text-start font-black">{t("الإنجاز", "Attainment")}</th>
                <th className="p-2 text-start font-black">{t("العمولة", "Commission")}</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {targets.length === 0 ? (
                <tr><td colSpan={7} className="p-4 text-center text-slate-400">{t("لا يوجد موديريتورون بعد — أضف واحدًا من فوق.", "No moderators yet — add one above.")}</td></tr>
              ) : targets.map((row) => (
                <TargetEditor key={row.username} row={row} cur={cur} saving={savingTarget === row.username} onSave={saveTarget} t={t} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function TargetEditor({ row, cur, saving, onSave, t }: {
  row: TargetRow; cur: string; saving: boolean;
  onSave: (row: TargetRow, target: number, rate: number) => void;
  t: (ar: string, en: string) => string;
}) {
  const [target, setTarget] = useState(String(row.target || ""));
  const [rate, setRate] = useState(String(row.rate || ""));
  useEffect(() => { setTarget(String(row.target || "")); setRate(String(row.rate || "")); }, [row.target, row.rate]);
  const pct = row.attainmentPct;
  return (
    <tr className="border-t border-slate-100">
      <td className="p-2 font-bold text-slate-800">{row.name}</td>
      <td className="p-2"><input value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, ""))} dir="ltr" className="w-24 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 outline-none focus:border-amber-400" /></td>
      <td className="p-2"><input value={rate} onChange={(e) => setRate(e.target.value.replace(/[^\d.]/g, ""))} dir="ltr" className="w-14 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 outline-none focus:border-amber-400" /></td>
      <td className="p-2 font-black text-emerald-700">{row.achieved.toLocaleString()} {cur}</td>
      <td className="p-2">
        {pct === null ? <span className="text-slate-400">—</span> : (
          <div className="flex items-center gap-1.5">
            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${pct >= 100 ? "bg-emerald-500" : "bg-amber-400"}`} style={{ width: `${Math.min(100, pct)}%` }} /></div>
            <span className="font-bold text-slate-600">{pct}%</span>
          </div>
        )}
      </td>
      <td className="p-2 font-black text-amber-700">{row.commission.toLocaleString()} {cur}</td>
      <td className="p-2"><button onClick={() => onSave(row, Number(target) || 0, Number(rate) || 0)} disabled={saving} className="rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-black text-white hover:bg-amber-600 disabled:opacity-50">{saving ? "…" : t("حفظ", "Save")}</button></td>
    </tr>
  );
}
