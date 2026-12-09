"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  Clipboard,
  Copy,
  DatabaseZap,
  Eye,
  Globe2,
  KeyRound,
  LockKeyhole,
  Search,
  Server,
  Share2,
  ShieldCheck,
  UserPlus,
  Users2,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useLanguage } from "@/context/LanguageContext";
import {
  IT_ACCESS_ASSIGNMENTS_KEY,
  itAccessCategories,
  itAccessEntries,
  itAccessRegions,
  type ITAccessAssignment,
  type ITAccessEntry,
} from "@/data/itAccessData";
import { verifyAdminGate } from "@/lib/admin-gate";

type EmployeeOption = {
  id: number;
  full_name: string;
  job_title: string | null;
};

const categoryIcons: Record<string, typeof Server> = {
  "Local Infrastructure": Server,
  "Subscriptions & Cloud": DatabaseZap,
  "Mail & Drive": Globe2,
  "Saudi Arabia": Globe2,
  "Egypt Operations": ShieldCheck,
  "Finance & Executive": Clipboard,
  "Developer Access": KeyRound,
};

function maskPassword(password: string) {
  if (!password) return "No password";
  return "•".repeat(Math.min(Math.max(password.length, 8), 14));
}

function readAssignments(): ITAccessAssignment[] {
  if (typeof window === "undefined") return [];

  try {
    const stored = localStorage.getItem(IT_ACCESS_ASSIGNMENTS_KEY);
    const parsed = stored ? JSON.parse(stored) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAssignments(assignments: ITAccessAssignment[]) {
  localStorage.setItem(IT_ACCESS_ASSIGNMENTS_KEY, JSON.stringify(assignments));
  window.dispatchEvent(new Event("it-access-assignments-updated"));
}

export default function ITAccessCoordinationPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const [isAccessGranted, setIsAccessGranted] = useState(false);
  const [gatePassword, setGatePassword] = useState("");
  const [countdown, setCountdown] = useState(10);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [region, setRegion] = useState("All");
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [assignments, setAssignments] = useState<ITAccessAssignment[]>([]);
  const [selectedReveal, setSelectedReveal] = useState<ITAccessEntry | null>(null);
  const [selectedShare, setSelectedShare] = useState<ITAccessEntry | null>(null);
  const [adminPassword, setAdminPassword] = useState("");
  const [isRevealed, setIsRevealed] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const isArabic = language === "ar";

  useEffect(() => {
    if (isAccessGranted) return;

    const timer = window.setInterval(() => {
      setCountdown((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          router.push("/");
          return 0;
        }

        return current - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isAccessGranted, router]);

  useEffect(() => {
    if (!isAccessGranted) return;

    setAssignments(readAssignments());

    const fetchEmployees = async () => {
      try {
        const res = await fetch("/api/employees");
        const payload = await res.json().catch(() => null);
        setEmployees(
          res.ok && payload?.ok ? ((payload.employees as EmployeeOption[]) ?? []) : [],
        );
      } catch {
        setEmployees([]);
      }
    };

    fetchEmployees();
  }, [isAccessGranted]);

  const filteredEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    return itAccessEntries.filter((entry) => {
      const matchesCategory = category === "All" || entry.category === category;
      const matchesRegion = region === "All" || entry.region === region;
      const haystack = [
        entry.title,
        entry.category,
        entry.region,
        entry.endpoint,
        entry.username,
        entry.responsible,
        entry.notes,
        entry.sourceSheet,
      ]
        .join(" ")
        .toLowerCase();

      return matchesCategory && matchesRegion && (!normalizedQuery || haystack.includes(normalizedQuery));
    });
  }, [category, query, region]);

  const stats = useMemo(
    () => [
      {
        label: isArabic ? "إجمالي الصلاحيات" : "Total Access Items",
        value: itAccessEntries.length,
        icon: KeyRound,
      },
      {
        label: isArabic ? "تصنيفات نشطة" : "Active Categories",
        value: itAccessCategories.length,
        icon: DatabaseZap,
      },
      {
        label: isArabic ? "مشاركات محفوظة" : "Saved Shares",
        value: assignments.length,
        icon: Share2,
      },
    ],
    [assignments.length, isArabic]
  );

  const showToast = (message: string) => {
    setToast(message);
    setTimeout(() => setToast(null), 2600);
  };

  const handleGateAccess = async () => {
    if (!(await verifyAdminGate(gatePassword))) {
      showToast(isArabic ? "كلمة مرور الأدمن غير صحيحة" : "Invalid admin password");
      return;
    }

    setIsAccessGranted(true);
    setCountdown(10);
    setGatePassword("");
  };

  const closeRevealModal = () => {
    setSelectedReveal(null);
    setAdminPassword("");
    setIsRevealed(false);
  };

  const handleReveal = async () => {
    if (!(await verifyAdminGate(adminPassword))) {
      showToast(isArabic ? "كلمة مرور الأدمن غير صحيحة" : "Invalid admin password");
      return;
    }

    setIsRevealed(true);
  };

  const copyValue = async (value: string) => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    showToast(isArabic ? "تم النسخ" : "Copied to clipboard");
  };

  const handleShare = () => {
    if (!selectedShare || !selectedEmployeeId) return;

    const nextAssignment: ITAccessAssignment = {
      accessId: selectedShare.id,
      employeeId: selectedEmployeeId,
      assignedAt: new Date().toISOString(),
    };

    const next = [
      ...assignments.filter(
        (item) =>
          !(item.accessId === nextAssignment.accessId && item.employeeId === nextAssignment.employeeId)
      ),
      nextAssignment,
    ];

    setAssignments(next);
    writeAssignments(next);
    setSelectedShare(null);
    setSelectedEmployeeId("");
    showToast(isArabic ? "تمت مشاركة الصلاحية مع الموظف" : "Access shared with employee");
  };

  if (!isAccessGranted) {
    return (
      <div className="flex min-h-[calc(100vh-140px)] items-center justify-center p-4" dir={isArabic ? "rtl" : "ltr"}>
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 18 }}
              className="fixed bottom-6 left-6 z-[80] rounded-2xl border border-rose-300/30 bg-rose-500/15 px-4 py-3 text-sm font-semibold text-rose-100 shadow-[0_0_32px_rgba(244,63,94,0.2)] backdrop-blur-xl"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.section
          initial={{ opacity: 0, scale: 0.94, y: 18 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="relative w-full max-w-xl overflow-hidden rounded-[2rem] border border-cyan-300/25 bg-slate-950/80 p-7 text-center shadow-[0_0_70px_rgba(34,211,238,0.16)] backdrop-blur-2xl"
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(34,211,238,0.18),transparent_36%),radial-gradient(circle_at_50%_100%,rgba(99,102,241,0.14),transparent_38%)]" />
          <div className="relative z-10">
            <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl border border-cyan-300/40 bg-cyan-500/10 text-cyan-100 shadow-[0_0_38px_rgba(34,211,238,0.22)]">
              <LockKeyhole className="h-11 w-11" />
            </div>

            <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-100">
              <AlertTriangle className="h-3.5 w-3.5" />
              {isArabic ? "منطقة صلاحيات حساسة" : "Restricted security zone"}
            </p>

            <h1 className="mt-4 text-3xl font-black text-white">
              {isArabic ? "IT Access coordination مغلقة" : "IT Access coordination is locked"}
            </h1>
            <p className="mx-auto mt-3 max-w-md text-sm leading-7 text-slate-300">
              {isArabic
                ? "للدخول لازم تكون مدير قسم الـ IT ولديك صلاحية الأدمن. أدخل باسورد الأدمن خلال 10 ثواني وإلا سيتم تحويلك تلقائياً للهوم."
                : "You must be the IT Department Manager with admin permission to continue. Enter the admin password within 10 seconds or you will be redirected home."}
            </p>

            <div className="mx-auto mt-6 flex h-20 w-20 items-center justify-center rounded-full border border-cyan-300/35 bg-slate-900/70 font-mono text-3xl font-black text-cyan-100 shadow-[0_0_35px_rgba(34,211,238,0.16)]">
              {countdown}
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <input
                type="password"
                value={gatePassword}
                onChange={(event) => setGatePassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleGateAccess();
                }}
                autoFocus
                placeholder={isArabic ? "ادخل باسورد الأدمن" : "Admin password"}
                className="min-w-0 flex-1 rounded-2xl border border-cyan-300/20 bg-slate-900/70 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-300/65 focus:shadow-[0_0_24px_rgba(34,211,238,0.18)]"
              />
              <button
                type="button"
                onClick={handleGateAccess}
                className="rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-5 py-3 text-sm font-bold text-emerald-100 transition hover:-translate-y-0.5 hover:bg-emerald-500/25 hover:shadow-[0_0_28px_rgba(16,185,129,0.22)]"
              >
                {isArabic ? "فتح الصفحة" : "Unlock"}
              </button>
            </div>
          </div>
        </motion.section>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir={isArabic ? "rtl" : "ltr"}>
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_15%,rgba(34,211,238,0.18),transparent_34%),radial-gradient(circle_at_80%_20%,rgba(99,102,241,0.16),transparent_32%)]" />
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/35 bg-cyan-500/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.22em] text-cyan-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              {isArabic ? "مركز تنسيق الصلاحيات" : "Secure Access Coordination"}
            </p>
            <h1 className="text-3xl font-black tracking-tight text-white sm:text-5xl">
              {isArabic ? "IT Access coordination" : "IT Access coordination"}
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-300">
              {isArabic
                ? "مستودع منظم لكل أكسس الشركة حسب مصر، السعودية، الاشتراكات، واللوكال. كلمات المرور مخفية ولا تظهر إلا بتأكيد أدمن."
                : "A structured access vault for Egypt, Saudi Arabia, subscriptions, local infrastructure, and internal systems. Passwords stay masked until admin verification."}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-300/25 bg-amber-500/10 p-4 text-sm text-amber-100">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4" />
              {isArabic ? "نطاق أمني داخلي" : "Internal Security Scope"}
            </div>
            <p className="mt-2 max-w-md text-xs leading-6 text-amber-100/80">
              {isArabic
                ? "المشاركة تحفظ الصلاحية في صفحة الموظف الشخصية وتظهر له كلمة المرور مباشرة داخل تبويب الصلاحيات."
                : "Sharing stores the access item on the employee profile and exposes the credential inside the employee access tab."}
            </p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {stats.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="glass-card rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <div className="rounded-xl border border-cyan-300/25 bg-cyan-500/10 p-3 text-cyan-100">
                  <Icon className="h-5 w-5" />
                </div>
                <span className="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                  Live
                </span>
              </div>
              <p className="mt-5 text-sm text-slate-400">{item.label}</p>
              <p className="mt-2 text-4xl font-black text-white">{item.value}</p>
            </div>
          );
        })}
      </section>

      <section className="glass-panel rounded-3xl p-4">
        <div className="grid gap-3 lg:grid-cols-[1.4fr_0.8fr_0.8fr]">
          <label className="relative">
            <Search className={`absolute top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-300 ${isArabic ? "right-4" : "left-4"}`} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={isArabic ? "ابحث باسم الخدمة، المستخدم، اللينك، أو المسؤول" : "Search service, username, endpoint, or owner"}
              className={`w-full rounded-2xl border border-cyan-300/20 bg-slate-950/55 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/60 focus:shadow-[0_0_24px_rgba(34,211,238,0.18)] ${isArabic ? "pr-11 pl-4" : "pl-11 pr-4"}`}
            />
          </label>

          <select
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/60"
          >
            <option value="All">{isArabic ? "كل التصنيفات" : "All Categories"}</option>
            {itAccessCategories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>

          <select
            value={region}
            onChange={(event) => setRegion(event.target.value)}
            className="rounded-2xl border border-white/10 bg-slate-950/55 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-300/60"
          >
            <option value="All">{isArabic ? "كل المناطق" : "All Regions"}</option>
            {itAccessRegions.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {filteredEntries.map((entry, index) => {
          const Icon = categoryIcons[entry.category] ?? KeyRound;

          return (
            <motion.article
              key={entry.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index * 0.012, 0.25) }}
              className="group overflow-hidden rounded-3xl border border-white/10 bg-slate-950/55 p-5 shadow-[0_18px_60px_rgba(2,6,23,0.35)] backdrop-blur-xl transition hover:-translate-y-1 hover:border-cyan-300/45 hover:bg-slate-900/60 hover:shadow-[0_0_34px_rgba(34,211,238,0.14)]"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="rounded-2xl border border-cyan-300/25 bg-cyan-500/10 p-3 text-cyan-100">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-300">
                    {entry.region}
                  </span>
                  <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-2.5 py-1 text-[11px] text-cyan-100">
                    {entry.category}
                  </span>
                </div>
              </div>

              <h2 className="mt-5 line-clamp-2 text-lg font-bold text-white">{entry.title}</h2>
              <p className="mt-2 line-clamp-1 font-mono text-xs text-cyan-200/80">
                {entry.endpoint || entry.sourceSheet}
              </p>

              <div className="mt-5 space-y-3 rounded-2xl border border-white/10 bg-black/20 p-4">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">
                    {isArabic ? "اسم المستخدم" : "Username"}
                  </p>
                  <p className="mt-1 truncate font-mono text-sm text-slate-100">
                    {entry.username || "N/A"}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">
                    {isArabic ? "كلمة المرور" : "Password"}
                  </p>
                  <p className="mt-1 font-mono text-sm text-cyan-100">
                    {maskPassword(entry.password)}
                  </p>
                </div>
              </div>

              <p className="mt-4 line-clamp-2 min-h-10 text-xs leading-5 text-slate-400">
                {entry.notes || entry.responsible || (isArabic ? "لا توجد ملاحظات" : "No notes")}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedReveal(entry)}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-300/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/20"
                >
                  <Eye className="h-4 w-4" />
                  {isArabic ? "عرض" : "Reveal"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedShare(entry);
                    setSelectedEmployeeId("");
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-300/30 bg-violet-500/10 px-3 py-2 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/20"
                >
                  <Share2 className="h-4 w-4" />
                  {isArabic ? "مشاركة" : "Share"}
                </button>
              </div>
            </motion.article>
          );
        })}
      </section>

      <AnimatePresence>
        {selectedReveal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xl"
          >
            <motion.div
              initial={{ scale: 0.94, y: 18 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 18 }}
              className="w-full max-w-xl rounded-3xl border border-cyan-300/25 bg-slate-950/95 p-6 shadow-[0_0_55px_rgba(34,211,238,0.18)]"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                    <LockKeyhole className="h-3.5 w-3.5" />
                    {isArabic ? "تحقق أدمن" : "Admin Verification"}
                  </p>
                  <h3 className="mt-4 text-2xl font-black text-white">{selectedReveal.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={closeRevealModal}
                  className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:border-rose-300/40 hover:text-rose-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {!isRevealed ? (
                <div className="mt-6 space-y-4">
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(event) => setAdminPassword(event.target.value)}
                    placeholder={isArabic ? "ادخل باسورد الأدمن" : "Enter admin password"}
                    className="w-full rounded-2xl border border-cyan-300/20 bg-slate-900/70 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-300/60 focus:shadow-[0_0_24px_rgba(34,211,238,0.16)]"
                    onKeyDown={(event) => {
                      if (event.key === "Enter") handleReveal();
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleReveal}
                    className="w-full rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-4 py-3 font-bold text-emerald-100 transition hover:bg-emerald-500/25"
                  >
                    {isArabic ? "تأكيد وعرض كلمة المرور" : "Verify and reveal password"}
                  </button>
                </div>
              ) : (
                <div className="mt-6 space-y-4">
                  {[
                    [isArabic ? "Endpoint" : "Endpoint", selectedReveal.endpoint],
                    [isArabic ? "Username" : "Username", selectedReveal.username],
                    [isArabic ? "Password" : "Password", selectedReveal.password],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-2xl border border-white/10 bg-black/25 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs uppercase tracking-[0.18em] text-slate-500">{label}</p>
                          <p className="mt-1 break-all font-mono text-sm text-slate-100">{value || "N/A"}</p>
                        </div>
                        {value ? (
                          <button
                            type="button"
                            onClick={() => copyValue(value)}
                            className="shrink-0 rounded-xl border border-cyan-300/25 bg-cyan-500/10 p-2 text-cyan-100 transition hover:bg-cyan-500/20"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}

        {selectedShare && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xl"
          >
            <motion.div
              initial={{ scale: 0.94, y: 18 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 18 }}
              className="w-full max-w-xl rounded-3xl border border-violet-300/25 bg-slate-950/95 p-6 shadow-[0_0_55px_rgba(139,92,246,0.18)]"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/10 px-3 py-1 text-xs text-violet-100">
                    <UserPlus className="h-3.5 w-3.5" />
                    {isArabic ? "مشاركة صلاحية" : "Share Access"}
                  </p>
                  <h3 className="mt-4 text-2xl font-black text-white">{selectedShare.title}</h3>
                  <p className="mt-2 text-sm text-slate-400">
                    {isArabic
                      ? "اختر موظف من فريق IT لإضافة هذه الصلاحية داخل صفحته الشخصية."
                      : "Choose an IT employee to attach this credential to their profile."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedShare(null)}
                  className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 transition hover:border-rose-300/40 hover:text-rose-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-6 space-y-4">
                <select
                  value={selectedEmployeeId}
                  onChange={(event) => setSelectedEmployeeId(event.target.value)}
                  className="w-full rounded-2xl border border-violet-300/20 bg-slate-900/70 px-4 py-3 text-sm text-white outline-none transition focus:border-violet-300/60"
                >
                  <option value="">{isArabic ? "اختر الموظف" : "Select employee"}</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>
                      {employee.full_name} {employee.job_title ? `- ${employee.job_title}` : ""}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleShare}
                  disabled={!selectedEmployeeId}
                  className="w-full rounded-2xl border border-violet-300/30 bg-violet-500/15 px-4 py-3 font-bold text-violet-100 transition hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isArabic ? "حفظ المشاركة" : "Save share"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 18 }}
            className="fixed bottom-6 left-6 z-[80] inline-flex items-center gap-2 rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-4 py-3 text-sm font-semibold text-emerald-100 shadow-[0_0_32px_rgba(16,185,129,0.2)] backdrop-blur-xl"
          >
            <CheckCircle2 className="h-4 w-4" />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
