"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeDollarSign, Loader2, RefreshCw, UserPlus } from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type Moderator = { username: string; display_name: string; brand: string | null };
type Report = {
  totals: { amount: number; deals: number; currency: string };
  byModerator: { name: string; amount: number; deals: number }[];
  byProduct: { product: string; amount: number; deals: number }[];
};

/** Manager-only tools on the Moderation page: create/assign leads + sales report. */
export function ModerationManagerPanel() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [isManager, setIsManager] = useState(false);
  const [moderators, setModerators] = useState<Moderator[]>([]);

  // Lead form
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [assignTo, setAssignTo] = useState("");
  const [creating, setCreating] = useState(false);
  const [leadMsg, setLeadMsg] = useState("");

  // Report
  const [period, setPeriod] = useState<"today" | "month" | "all">("month");
  const [report, setReport] = useState<Report | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    const role = (localStorage.getItem("user_role") || "").toLowerCase();
    const title = (localStorage.getItem("ops_matrix_display_title") || "").toLowerCase();
    setIsManager(role === "admin" || title.includes("manager") || title.includes("مدير"));
    fetch("/api/call-center/agents?activeOnly=1&team=moderation")
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          setModerators(
            (j.agents || [])
              .filter((a: { role?: string }) => a.role !== "manager")
              .map((a: Moderator) => ({ username: a.username, display_name: a.display_name, brand: a.brand })),
          );
        }
      })
      .catch(() => {});
  }, []);

  const loadReport = useCallback(async () => {
    setLoadingReport(true);
    try {
      const res = await fetch(`/api/moderation/report?period=${period}`);
      const json = await res.json();
      if (json.ok) setReport(json as Report);
    } catch {
      /* ignore */
    } finally {
      setLoadingReport(false);
    }
  }, [period]);

  useEffect(() => {
    if (isManager) void loadReport();
  }, [isManager, loadReport]);

  async function createLead() {
    if (!phone.replace(/\D/g, "") || !assignTo) {
      setLeadMsg(t("اكتب الرقم واختر الموديريتور", "Enter a phone and pick a moderator"));
      return;
    }
    setCreating(true);
    setLeadMsg("");
    try {
      const res = await fetch("/api/moderation/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, name, agentUsername: assignTo }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "failed");
      setLeadMsg(t("✅ اتعمل الليد واتوزّع على الموديريتور", "✅ Lead created & assigned"));
      setName("");
      setPhone("");
      window.setTimeout(() => setLeadMsg(""), 5000);
    } catch (e) {
      setLeadMsg(e instanceof Error ? e.message : t("فشل", "Failed"));
    } finally {
      setCreating(false);
    }
  }

  if (!isManager) return null;

  return (
    <div className="grid gap-4 lg:grid-cols-2" dir={isAr ? "rtl" : "ltr"}>
      {/* Create & assign lead */}
      <section className="rounded-2xl border border-violet-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-black text-violet-800">
          <UserPlus className="h-4 w-4" />
          {t("إنشاء ليد وتوزيعه على موديريتور", "Create & assign a lead")}
        </h3>
        <div className="grid gap-2 sm:grid-cols-2">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("اسم العميل", "Customer name")}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-violet-300"
          />
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ""))}
            placeholder={t("رقم الواتساب (بمفتاح الدولة)", "WhatsApp number (with code)")}
            dir="ltr"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-violet-300"
          />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <select
            value={assignTo}
            onChange={(e) => setAssignTo(e.target.value)}
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold outline-none focus:border-violet-300"
          >
            <option value="">{t("— اختر الموديريتور —", "— pick moderator —")}</option>
            {moderators.map((m) => (
              <option key={m.username} value={m.username}>
                {m.display_name}{m.brand ? ` (${m.brand})` : ""}
              </option>
            ))}
          </select>
          <button
            onClick={() => void createLead()}
            disabled={creating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-black text-white hover:bg-violet-700 disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
            {t("إضافة", "Add")}
          </button>
        </div>
        {leadMsg && <p className="mt-2 text-xs font-bold text-violet-700">{leadMsg}</p>}
        <p className="mt-2 text-[11px] font-medium text-slate-400">
          {t("بيتحط في صندوق الموديريتور فورًا ويتسجّل كـ Lead في الـ CRM.", "Instantly appears in the moderator's inbox and is logged as a CRM lead.")}
        </p>
      </section>

      {/* Sales report */}
      <section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-black text-emerald-800">
            <BadgeDollarSign className="h-4 w-4" />
            {t("تقرير مبيعات الموديريشن", "Moderation sales report")}
          </h3>
          <div className="flex items-center gap-1">
            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as "today" | "month" | "all")}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold outline-none"
            >
              <option value="today">{t("اليوم", "Today")}</option>
              <option value="month">{t("الشهر", "Month")}</option>
              <option value="all">{t("الكل", "All")}</option>
            </select>
            <button onClick={() => void loadReport()} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100">
              <RefreshCw className={`h-4 w-4 ${loadingReport ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        <div className="mb-3 flex items-center gap-3 rounded-xl bg-emerald-50 px-3 py-2">
          <div>
            <p className="text-[10px] font-black uppercase text-emerald-600">{t("إجمالي المبيعات", "Total sales")}</p>
            <p className="text-lg font-black text-emerald-800">
              {(report?.totals.amount || 0).toLocaleString()} {report?.totals.currency || "SAR"}
            </p>
          </div>
          <div className="ms-auto text-end">
            <p className="text-[10px] font-black uppercase text-emerald-600">{t("عدد الصفقات", "Deals")}</p>
            <p className="text-lg font-black text-emerald-800">{report?.totals.deals || 0}</p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] font-black text-slate-500">{t("حسب الموديريتور", "By moderator")}</p>
            {(report?.byModerator || []).length === 0 ? (
              <p className="text-xs text-slate-400">{t("لا يوجد", "None")}</p>
            ) : (
              <ul className="space-y-1">
                {report!.byModerator.map((m, i) => (
                  <li key={i} className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-xs">
                    <span className="font-bold text-slate-700">{m.name}</span>
                    <span className="font-black text-emerald-700">{m.amount.toLocaleString()} ({m.deals})</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <p className="mb-1 text-[11px] font-black text-slate-500">{t("حسب الجهاز", "By device")}</p>
            {(report?.byProduct || []).length === 0 ? (
              <p className="text-xs text-slate-400">{t("لا يوجد", "None")}</p>
            ) : (
              <ul className="space-y-1">
                {report!.byProduct.map((p, i) => (
                  <li key={i} className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1 text-xs">
                    <span className="font-bold text-slate-700">{p.product}</span>
                    <span className="font-black text-emerald-700">{p.deals}× — {p.amount.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
