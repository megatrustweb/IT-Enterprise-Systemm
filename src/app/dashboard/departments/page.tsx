"use client";

import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import {
  BriefcaseBusiness,
  Building2,
  Loader2,
  Mail,
  Phone,
  Plus,
  Trash2,
  Users,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import InteractiveTiltCard from "../../../components/interactive-tilt-card";
import { useLanguage } from "@/context/LanguageContext";

type DepartmentEmployee = {
  id: number;
  full_name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
};

type Department = {
  id: number;
  name: string;
  employees: DepartmentEmployee[] | null;
};

type Toast = {
  type: "success" | "error";
  message: string;
} | null;

const coreCompanies = [
  {
    name: "Taskedin SAAS App",
    logo: "/Logos/taskedin.jpg",
    accent: "from-violet-500/20 via-slate-950/40 to-cyan-500/10",
  },
  {
    name: "SANAD",
    logo: "/Logos/Sanad.jpg",
    accent: "from-emerald-500/20 via-slate-950/40 to-cyan-500/10",
  },
  {
    name: "Mega ERP",
    logo: "/Logos/mega%20erp.png",
    accent: "from-sky-500/20 via-slate-950/40 to-blue-500/10",
  },
  {
    name: "Mega Trust Group",
    logo: "/mega-trust-logo.png",
    accent: "from-amber-500/20 via-slate-950/40 to-cyan-500/10",
  },
];

export default function DepartmentsPage() {
  const { t, language } = useLanguage();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState<Department | null>(
    null
  );
  const [newDepartment, setNewDepartment] = useState("");
  const [toast, setToast] = useState<Toast>(null);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 2500);
  };

  const fetchDepartments = async (showLoader = true) => {
    if (showLoader) setIsLoading(true);

    try {
      const res = await fetch("/api/departments?with_employees=1");
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok) {
        showToast("error", "فشل تحميل الإدارات.");
      } else {
        setDepartments((payload.departments as Department[]) ?? []);
      }
    } catch {
      showToast("error", "فشل تحميل الإدارات.");
    }

    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    void fetchDepartments();

    // departments is server-only now (anon revoked); poll instead of realtime.
    const interval = window.setInterval(() => void fetchDepartments(false), 20000);

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  const handleAddDepartment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newDepartment.trim();
    if (!name) {
      showToast("error", "اسم الإدارة مطلوب.");
      return;
    }

    setIsSubmitting(true);
    const res = await fetch("/api/departments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    const payload = await res.json().catch(() => null);
    setIsSubmitting(false);

    if (!res.ok || !payload?.ok) {
      showToast("error", "تعذر إضافة الإدارة.");
      return;
    }

    setNewDepartment("");
    setShowAddModal(false);
    showToast("success", "تمت إضافة الإدارة بنجاح.");
    void fetchDepartments(false);
  };

  const handleDeleteDepartment = async (id: number) => {
    const confirmed = window.confirm("هل تريد حذف هذه الإدارة؟");
    if (!confirmed) return;

    const res = await fetch(`/api/departments?id=${encodeURIComponent(String(id))}`, {
      method: "DELETE",
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok) {
      showToast("error", "تعذر حذف الإدارة.");
      return;
    }

    showToast("success", "تم حذف الإدارة.");
    if (selectedDepartment?.id === id) {
      setSelectedDepartment(null);
    }
    void fetchDepartments(false);
  };

  return (
    <div dir={language === "ar" ? "rtl" : "ltr"}>
      <header className="glass-panel mb-6 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="neon-title text-2xl font-bold tracking-tight">{t.departmentsPageTitle}</h1>
            <p className="mt-1 text-sm text-slate-200/85">
              {t.departmentsPageDescription}
            </p>
          </div>
          <button
            onClick={() => setShowAddModal(true)}
            className="rounded-xl border border-cyan-300/45 bg-cyan-500/15 px-4 py-2 text-sm text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.24)] transition hover:-translate-y-0.5 hover:bg-cyan-500/25"
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="h-4 w-4" />
              {t.addDepartment}
            </span>
          </button>
        </div>
      </header>

      <section className="glass-panel mb-6 rounded-3xl p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-300/80">
              {language === "ar" ? "Mega Trust Core Companies" : "Mega Trust Core Companies"}
            </p>
            <h2 className="mt-1 text-lg font-bold text-slate-50">
              {language === "ar" ? "الشركات الأساسية داخل المجموعة" : "Group Core Companies"}
            </h2>
          </div>
          <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
            {coreCompanies.length} {language === "ar" ? "شركات" : "companies"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {coreCompanies.map((company) => (
            <motion.div
              key={company.name}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`group relative overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br ${company.accent} p-4 shadow-[0_18px_45px_rgba(2,6,23,0.35)] backdrop-blur-xl transition duration-300 hover:-translate-y-1 hover:border-cyan-300/40 hover:shadow-[0_0_34px_rgba(34,211,238,0.16)]`}
            >
              <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-300/70 to-transparent opacity-70" />
              <div className="flex items-center gap-3">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-white p-1.5 shadow-[0_0_22px_rgba(34,211,238,0.12)]">
                  <Image
                    src={company.logo}
                    alt={`${company.name} logo`}
                    width={56}
                    height={56}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-black text-white">
                    {company.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-300">
                    {language === "ar" ? "شركة أساسية" : "Core company"}
                  </p>
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {isLoading ? (
        <div className="glass-panel flex h-56 items-center justify-center rounded-3xl">
          <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {departments.map((department) => {
            const employeeCount = department.employees?.length || 0;

            return (
              <div
                key={department.id}
                className="cursor-pointer"
                onClick={() => setSelectedDepartment(department)}
              >
                <InteractiveTiltCard
                  glowColor="rgba(34,211,238,0.35)"
                  className="glass-card rounded-2xl p-5 transition duration-300 hover:border-cyan-300/60"
                >
                  <div style={{ transform: "translateZ(18px)" }}>
                    <div className="mb-4 flex items-start justify-between">
                      <div className="rounded-xl border border-cyan-300/30 bg-cyan-500/15 p-2 text-cyan-200">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleDeleteDepartment(department.id);
                        }}
                        className="rounded-lg border border-red-400/40 bg-red-500/10 px-2 py-1 text-xs text-red-200 transition hover:bg-red-500/20"
                      >
                        <span className="inline-flex items-center gap-1">
                          <Trash2 className="h-3.5 w-3.5" />
                          {t.delete}
                        </span>
                      </button>
                    </div>

                    <h2 className="text-lg font-semibold text-cyan-100">
                      {department.name}
                    </h2>
                    <p className="mt-1 text-xs text-slate-300/80">
                      Department ID: #{department.id}
                    </p>

                    <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/35 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                      <Users className="h-3.5 w-3.5" />
                      {t.employeeCount}: {employeeCount}
                    </div>
                  </div>
                </InteractiveTiltCard>
              </div>
            );
          })}
        </div>
      )}

      {!isLoading && departments.length === 0 && (
        <div className="glass-panel mt-4 rounded-2xl border-dashed p-6 text-center text-sm text-slate-300">
          {t.noDepartmentsYet}
        </div>
      )}

      <AnimatePresence>
        {showAddModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
          >
            <motion.form
              initial={{ y: 20, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0 }}
              onSubmit={handleAddDepartment}
              className="glass-panel w-full max-w-md rounded-3xl p-6"
            >
              <h3 className="text-lg font-semibold text-cyan-100 neon-title">
                {t.addNewDepartment}
              </h3>
              <label className="mt-4 block text-sm text-slate-200">
                {t.departmentName}
                <input
                  value={newDepartment}
                  onChange={(event) => setNewDepartment(event.target.value)}
                  className="cyber-input mt-2 w-full rounded-xl px-3 py-2 text-sm"
                  placeholder="مثال: إدارة تقنية المعلومات"
                />
              </label>

              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="rounded-xl border border-white/20 bg-slate-900/40 px-4 py-2 text-sm text-slate-200"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl border border-cyan-300/45 bg-cyan-500/15 px-4 py-2 text-sm text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.22)] disabled:opacity-70"
                >
                  <span className="inline-flex items-center gap-2">
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Plus className="h-4 w-4" />
                    )}
                    {t.save}
                  </span>
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedDepartment && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ y: 20, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0 }}
              className="glass-panel w-full max-w-4xl rounded-3xl p-6"
            >
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="neon-title text-xl font-semibold text-cyan-100">
                    {t.departmentEmployees}: {selectedDepartment.name}
                  </h3>
                  <p className="mt-1 inline-flex items-center gap-2 text-sm text-slate-300">
                    <Users className="h-4 w-4 text-cyan-300" />
                    {t.employeeCount}: {selectedDepartment.employees?.length || 0}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedDepartment(null)}
                  className="rounded-xl border border-white/20 bg-slate-900/40 px-4 py-2 text-sm text-slate-200 transition hover:border-cyan-300/45 hover:text-cyan-100"
                >
                  {t.close}
                </button>
              </div>

              {selectedDepartment.employees &&
              selectedDepartment.employees.length > 0 ? (
                <div className="grid gap-3 md:grid-cols-2">
                  {selectedDepartment.employees.map((employee) => (
                    <div
                      key={employee.id}
                      className="rounded-2xl border border-white/10 bg-slate-900/45 p-4 backdrop-blur-xl shadow-[0_12px_30px_rgba(0,0,0,0.3)]"
                    >
                      <h4 className="text-base font-semibold text-cyan-100">
                        {employee.full_name}
                      </h4>
                      <div className="mt-2 space-y-1.5 text-sm text-slate-200/90">
                        <p className="inline-flex items-center gap-2">
                          <BriefcaseBusiness className="h-4 w-4 text-cyan-300" />
                          الوظيفة: {employee.job_title || "غير محدد"}
                        </p>
                        <p className="inline-flex items-center gap-2">
                          <Mail className="h-4 w-4 text-cyan-300" />
                          {employee.email || "-"}
                        </p>
                        <p className="inline-flex items-center gap-2">
                          <Phone className="h-4 w-4 text-cyan-300" />
                          {employee.phone || "-"}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-white/15 bg-slate-900/35 p-8 text-center text-sm text-slate-300">
                  {t.noEmployeesRegistered}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className={`fixed bottom-5 left-5 rounded-xl border px-4 py-2 text-sm shadow-[0_0_25px_rgba(2,132,199,0.24)] ${
              toast.type === "success"
                ? "border-emerald-300/40 bg-emerald-500/20 text-emerald-100"
                : "border-red-300/40 bg-red-500/20 text-red-100"
            }`}
          >
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
