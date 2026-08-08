"use client";

import { useState } from "react";
import Link from "next/link";
import { Users2, Building2, KeyRound, Network, Clock, Timer, CalendarDays, Wallet, UserPlus, Loader2, Gauge } from "lucide-react";
import { OdooEmbed } from "@/components/odoo-embed";
import { KpiDashboard } from "@/components/kpi-dashboard";
import { useLanguage } from "@/context/LanguageContext";

type Tab = "employees" | "structure" | "attendance" | "overtime" | "leave" | "payroll" | "recruitment" | "kpi";

/**
 * Human Resources workspace — powered by Odoo HR (employees migrated in). Phase 1:
 * the employee 360 records + org structure. Attendance/overtime, leave, payroll
 * (EG+KSA), recruitment and the KPI system land in later phases.
 */
export default function HrWorkspacePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);
  const [tab, setTab] = useState<Tab>("employees");
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState("");

  // Onboarding bridge: turn newly-hired Odoo employees (with no system login yet)
  // into system accounts — auto username + password — so they can sign in.
  async function onboardSync() {
    setSyncing(true);
    setSyncMsg("");
    try {
      const r = await fetch("/api/hr/onboard-sync", { method: "POST" });
      const j = await r.json();
      setSyncMsg(
        j.ok
          ? t(`تمت المزامنة — ${j.created} حساب جديد (${j.skipped} موجود)`, `Synced — ${j.created} new account(s), ${j.skipped} existing`)
          : j.error || t("فشلت المزامنة", "Sync failed"),
      );
    } catch {
      setSyncMsg(t("خطأ في المزامنة", "Sync error"));
    } finally {
      setSyncing(false);
      window.setTimeout(() => setSyncMsg(""), 10000);
    }
  }

  const tabBtn = (key: Tab, label: string, Icon: React.ComponentType<{ className?: string }>) => (
    <button
      onClick={() => setTab(key)}
      className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-bold transition ${tab === key ? "bg-emerald-600 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );

  return (
    <div className="space-y-4" dir={isAr ? "rtl" : "ltr"}>
      <section className="rounded-3xl border border-emerald-200 bg-emerald-50/70 p-6 shadow-[0_22px_60px_rgba(15,23,42,0.08)]">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-black uppercase tracking-[0.18em] text-emerald-900">
          <Users2 className="h-3.5 w-3.5" /> HUMAN RESOURCES
        </p>
        <h1 className="text-3xl font-black tracking-tight text-slate-950 sm:text-4xl">
          {t("قسم الموارد البشرية", "Human Resources")}
        </h1>
        <p className="mt-3 max-w-3xl text-sm font-semibold leading-7 text-slate-700">
          {t(
            "نظام HR متكامل على Odoo — ملفات الموظفين والهيكل الإداري. (المراحل القادمة: الحضور والأوفر تايم، الإجازات، المرتبات مصر+السعودية، التعيينات، ونظام KPI).",
            "A full Odoo-powered HR system — employee records & org structure. (Coming: attendance/overtime, leave, payroll EG+KSA, recruitment, and the KPI system).",
          )}
        </p>
      </section>

      {/* Tabs + quick links to the native account/department admin. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {tabBtn("employees", t("الموظفون", "Employees"), Users2)}
        {tabBtn("structure", t("الهيكل والإدارات", "Structure & Departments"), Network)}
        {tabBtn("attendance", t("الحضور", "Attendance"), Clock)}
        {tabBtn("overtime", t("الأوفر تايم", "Overtime"), Timer)}
        {tabBtn("leave", t("الإجازات", "Time Off"), CalendarDays)}
        {tabBtn("payroll", t("المرتبات", "Payroll"), Wallet)}
        {tabBtn("recruitment", t("التعيينات", "Recruitment"), UserPlus)}
        {tabBtn("kpi", t("مؤشرات الأداء KPI", "KPI"), Gauge)}
        <div className="ms-auto flex items-center gap-2">
          <button
            onClick={() => void onboardSync()}
            disabled={syncing}
            title={t("إنشاء حسابات دخول للموظفين المعيّنين حديثًا من أودو", "Create login accounts for newly-hired Odoo employees")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-100 disabled:opacity-50"
          >
            {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
            {t("مزامنة التعيينات الجديدة", "Onboard new hires")}
          </button>
          <Link
            href="/dashboard/employees"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {t("حسابات الدخول", "Login accounts")}
          </Link>
          <Link
            href="/dashboard/departments"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition hover:bg-slate-50"
          >
            <Building2 className="h-3.5 w-3.5" />
            {t("بيانات الإدارات", "Departments data")}
          </Link>
        </div>
      </div>

      {syncMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800">
          {syncMsg}
        </div>
      )}

      {tab === "employees" && (
        <OdooEmbed
          path="/web#action=hr.open_view_employee_list_my"
          title="Odoo HR — Employees"
          note={t("ملفات الموظفين في Odoo HR — الوظيفة، الإدارة، العقد، والبيانات الكاملة.", "Employee records in Odoo HR — job, department, contract & full profile.")}
          height="80vh"
        />
      )}
      {tab === "structure" && (
        <OdooEmbed
          path="/web#action=hr.hr_department_kanban_action"
          title="Odoo HR — Departments"
          note={t("الهيكل الإداري والإدارات — عدد الموظفين ومدير كل إدارة.", "Org structure & departments — headcount and manager per department.")}
          height="80vh"
        />
      )}
      {tab === "attendance" && (
        <OdooEmbed
          path="/web#action=hr_attendance.hr_attendance_action"
          title="Odoo HR — Attendance"
          note={t("الحضور والانصراف — تسجيلات الحضور وساعات العمل لكل موظف.", "Check-in / check-out — attendance records and worked hours per employee.")}
          height="80vh"
        />
      )}
      {tab === "overtime" && (
        <OdooEmbed
          path="/web#action=hr_attendance.hr_attendance_overtime_action"
          title="Odoo HR — Overtime"
          note={t("الأوفر تايم — الساعات الإضافية المحسوبة تلقائيًا مقابل جدول العمل.", "Overtime — extra hours auto-computed against each employee's working schedule.")}
          height="80vh"
        />
      )}
      {tab === "leave" && (
        <OdooEmbed
          path="/web#action=hr_holidays.hr_leave_action_action_approve_department"
          title="Odoo HR — Time Off"
          note={t("الإجازات — الطلبات والأرصدة والموافقات لكل الموظفين.", "Time Off — requests, balances and approvals for all employees.")}
          height="80vh"
        />
      )}
      {tab === "payroll" && (
        <OdooEmbed
          path="/web#action=payroll.hr_payslip_run_action"
          title="Odoo HR — Payroll"
          note={t("المرتبات — كشوف رواتب شهرية (مصر + السعودية): أساسي + بدلات + أوفر تايم − تأمينات/ضرائب/GOSI. الأسعار قابلة للتعديل ويراجعها الحساب.", "Payroll — monthly runs (EG + KSA): basic + allowances + overtime − insurance/tax/GOSI. Rates are editable and finance-confirmed.")}
          height="80vh"
        />
      )}
      {tab === "recruitment" && (
        <OdooEmbed
          path="/web#action=hr_recruitment.action_hr_job"
          title="Odoo HR — Recruitment"
          note={t("التعيينات — الوظائف الشاغرة ومسار المتقدمين (تقديم ← مقابلة ← عرض ← تعيين). عند التعيين اضغط «مزامنة التعيينات الجديدة» لإنشاء حساب الدخول.", "Recruitment — job openings & applicant pipeline (applied → interview → offer → hired). After hiring, click “Onboard new hires” to create the login account.")}
          height="80vh"
        />
      )}
      {tab === "kpi" && <KpiDashboard />}
    </div>
  );
}
