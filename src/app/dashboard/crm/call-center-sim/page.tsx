"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Clock3,
  ExternalLink,
  Pencil,
  RadioTower,
  Save,
  Signal,
  Trash2,
  X,
} from "lucide-react";
import { useLanguage } from "@/context/LanguageContext";

type SimRegion = "egypt" | "ksa";

type CallCenterSim = {
  id: string;
  region: SimRegion;
  phoneNumber: string;
  registeredAt: string;
  packageName: string;
  usedMinutes: number;
  note?: string;
};

const storageKey = "megamatrix_call_center_sims_v1";

const initialSims: CallCenterSim[] = [
  "01097639432",
  "01020038760",
  "01060108413",
  "01050506451",
  "01030177735",
  "01018596682",
  "01060108786",
  "01050974996",
  "01060106932",
].map((phoneNumber, index) => ({
  id: `egypt-${phoneNumber}`,
  region: "egypt",
  phoneNumber,
  registeredAt: "2026-06-19",
  packageName: "Egypt Call Center Voice Bundle",
  usedMinutes: 0,
  note: index === 0 ? "Primary Egypt queue" : "",
}));

initialSims.push(
  ...[
    { phoneNumber: "0573552377", note: "" },
    { phoneNumber: "0573625009", note: "Birdie Dash Cam receiving line" },
    { phoneNumber: "0573557387", note: "" },
    { phoneNumber: "0573650054", note: "" },
    { phoneNumber: "0557473993", note: "" },
    { phoneNumber: "0573650071", note: "" },
    { phoneNumber: "0557474911", note: "" },
    { phoneNumber: "051575947", note: "" },
  ].map((line) => ({
    id: `ksa-${line.phoneNumber}`,
    region: "ksa" as const,
    phoneNumber: line.phoneNumber,
    registeredAt: "2026-06-19",
    packageName: "KSA Call Center Voice Bundle",
    usedMinutes: 0,
    note: line.note,
  })),
);

const emptyForm: CallCenterSim = {
  id: "",
  region: "egypt",
  phoneNumber: "",
  registeredAt: "2026-06-19",
  packageName: "",
  usedMinutes: 0,
  note: "",
};

export default function CallCenterSimPage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const [sims, setSims] = useState<CallCenterSim[]>(initialSims);
  const [editingSim, setEditingSim] = useState<CallCenterSim | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);

  const isAdminUser = userRole === "admin";

  useEffect(() => {
    setUserRole(window.localStorage.getItem("user_role"));

    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as CallCenterSim[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSims(parsed);
        }
      }
    } catch {
      setSims(initialSims);
    }
  }, []);

  useEffect(() => {
    window.localStorage.setItem(storageKey, JSON.stringify(sims));
  }, [sims]);

  const groupedSims = useMemo(
    () => ({
      egypt: sims.filter((sim) => sim.region === "egypt"),
      ksa: sims.filter((sim) => sim.region === "ksa"),
    }),
    [sims],
  );

  const totals = useMemo(
    () => ({
      allLines: sims.length,
      egypt: groupedSims.egypt.length,
      ksa: groupedSims.ksa.length,
      minutes: sims.reduce((total, sim) => total + Number(sim.usedMinutes || 0), 0),
    }),
    [groupedSims.egypt.length, groupedSims.ksa.length, sims],
  );

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3000);
  };

  const requireAdminPassword = () => {
    if (!isAdminUser) {
      showToast(isAr ? "التعديل والمسح متاحان للأدمن فقط." : "Edit and delete are admin-only.");
      return false;
    }

    const password = window.prompt(
      isAr ? "أدخل باسورد الأدمن للمتابعة" : "Enter admin password to continue",
    );
    if (password !== "5608300") {
      showToast(isAr ? "باسورد الأدمن غير صحيح." : "Invalid admin password.");
      return false;
    }

    return true;
  };

  const openEditModal = (sim: CallCenterSim) => {
    if (!requireAdminPassword()) return;
    setEditingSim({ ...sim });
  };

  const deleteSim = (sim: CallCenterSim) => {
    if (!requireAdminPassword()) return;

    const confirmed = window.confirm(
      isAr
        ? `هل تريد حذف الخط ${sim.phoneNumber}؟`
        : `Delete line ${sim.phoneNumber}?`,
    );
    if (!confirmed) return;

    setSims((current) => current.filter((item) => item.id !== sim.id));
    showToast(isAr ? "تم حذف الخط." : "SIM line deleted.");
  };

  const saveEditedSim = () => {
    if (!editingSim) return;
    if (!editingSim.phoneNumber.trim()) {
      showToast(isAr ? "رقم الخط مطلوب." : "Phone number is required.");
      return;
    }

    setSims((current) =>
      current.map((sim) =>
        sim.id === editingSim.id
          ? {
              ...editingSim,
              phoneNumber: editingSim.phoneNumber.trim(),
              packageName: editingSim.packageName.trim() || "Voice Bundle",
              usedMinutes: Number(editingSim.usedMinutes || 0),
            }
          : sim,
      ),
    );
    setEditingSim(null);
    showToast(isAr ? "تم حفظ تعديل الخط." : "SIM line updated.");
  };

  const renderSimGrid = (region: SimRegion, title: string, subtitle: string) => {
    const lines = groupedSims[region];

    return (
      <section className="rounded-3xl border border-white/10 bg-slate-950/65 p-5 shadow-[0_22px_60px_rgba(2,6,23,0.35)] backdrop-blur-2xl">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-violet-300">
              {subtitle}
            </p>
            <h2 className="mt-2 text-2xl font-black text-white">{title}</h2>
          </div>
          <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-bold text-cyan-100">
            {lines.length} {isAr ? "خط" : "lines"}
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {lines.map((sim) => (
            <article
              key={sim.id}
              className="group relative overflow-hidden rounded-3xl border border-white/10 bg-slate-900/55 p-4 transition hover:-translate-y-1 hover:border-cyan-300/40 hover:bg-slate-900/75 hover:shadow-[0_0_34px_rgba(34,211,238,0.16)]"
            >
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,rgba(34,211,238,0.11),transparent_34%),radial-gradient(circle_at_88%_100%,rgba(167,139,250,0.11),transparent_34%)] opacity-80" />
              <div className="relative flex items-start justify-between gap-3">
                <div className="rounded-2xl border border-cyan-300/20 bg-cyan-500/10 p-3 text-cyan-100">
                  <Signal className="h-5 w-5" />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(sim)}
                    className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 p-2 text-cyan-100 transition hover:bg-cyan-500/20"
                    title={isAr ? "تعديل" : "Edit"}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSim(sim)}
                    className="rounded-xl border border-rose-300/30 bg-rose-500/10 p-2 text-rose-100 transition hover:bg-rose-500/20"
                    title={isAr ? "مسح" : "Delete"}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="relative mt-5">
                <p className="font-mono text-2xl font-black tracking-tight text-white">
                  {sim.phoneNumber}
                </p>
                <p className="mt-2 text-sm font-semibold text-slate-200">
                  {sim.packageName}
                </p>
                {sim.note ? (
                  <p className="mt-2 rounded-full border border-amber-300/25 bg-amber-500/10 px-3 py-1 text-xs text-amber-100">
                    {sim.note}
                  </p>
                ) : null}

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                    <p className="text-slate-400">{isAr ? "التاريخ" : "Date"}</p>
                    <p className="mt-1 font-mono font-bold text-cyan-100">
                      {sim.registeredAt}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                    <p className="text-slate-400">{isAr ? "الدقائق" : "Minutes"}</p>
                    <p className="mt-1 font-mono font-bold text-emerald-100">
                      {sim.usedMinutes.toLocaleString(isAr ? "ar-EG" : "en-US")}
                    </p>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-6 text-slate-100" dir={isAr ? "rtl" : "ltr"}>
      <section className="relative overflow-hidden rounded-3xl border border-violet-300/20 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(167,139,250,0.12)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(167,139,250,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(34,211,238,0.04)_1px,transparent_1px)] bg-[size:32px_32px] opacity-40" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <Link
              href="/dashboard/crm"
              className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300 transition hover:border-violet-300/40 hover:text-violet-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {isAr ? "رجوع" : "Back"}
            </Link>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-violet-100">
              <RadioTower className="h-3.5 w-3.5" />
              SIM CONTROL
            </p>
            <h1 className="text-3xl font-black text-white sm:text-5xl">
              Call Center SIM Controlar
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
              {isAr
                ? "إدارة خطوط الكول سنتر المصري والسعودي، الباقات، تاريخ التشغيل، وعدد الدقائق المستخدمة لكل خط."
                : "Manage Egypt and KSA call-center lines, packages, activation dates, and consumed minutes per SIM."}
            </p>
            <a
              href="https://controlar.com/en/"
              target="_blank"
              rel="noreferrer"
              className="mt-5 inline-flex items-center gap-2 rounded-2xl border border-violet-300/35 bg-violet-500/10 px-4 py-2 text-sm font-semibold text-violet-100 transition hover:-translate-y-0.5 hover:bg-violet-500/20"
            >
              <ExternalLink className="h-4 w-4" />
              Open Controlar
            </a>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:min-w-[430px]">
            {[
              { label: isAr ? "إجمالي الخطوط" : "Total lines", value: totals.allLines },
              { label: isAr ? "خطوط مصر" : "Egypt lines", value: totals.egypt },
              { label: isAr ? "خطوط السعودية" : "KSA lines", value: totals.ksa },
              { label: isAr ? "الدقائق المستخدمة" : "Used minutes", value: totals.minutes },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-2xl border border-white/10 bg-slate-950/55 p-4 backdrop-blur-xl"
              >
                <p className="text-xs text-slate-400">{item.label}</p>
                <p className="mt-2 font-mono text-2xl font-black text-white">
                  {item.value.toLocaleString(isAr ? "ar-EG" : "en-US")}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {toast && (
        <div className="rounded-2xl border border-cyan-300/30 bg-cyan-500/10 px-4 py-3 text-sm text-cyan-100">
          {toast}
        </div>
      )}

      {renderSimGrid(
        "egypt",
        isAr ? "خطوط الكول سنتر - مصر" : "Egypt Call Center Lines",
        "EGYPT VOICE GATEWAY",
      )}
      {renderSimGrid(
        "ksa",
        isAr ? "خطوط الكول سنتر - السعودية" : "KSA Call Center Lines",
        "KSA VOICE GATEWAY",
      )}

      {editingSim && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl">
          <div className="w-full max-w-2xl rounded-3xl border border-violet-300/25 bg-slate-950/95 p-6 shadow-[0_0_60px_rgba(167,139,250,0.24)]">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-violet-300">
                  {isAr ? "تعديل خط" : "Edit SIM line"}
                </p>
                <h2 className="mt-2 text-2xl font-black text-white">
                  {editingSim.phoneNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingSim(null)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300 transition hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm text-slate-200">
                {isAr ? "المنطقة" : "Region"}
                <select
                  value={editingSim.region}
                  onChange={(event) =>
                    setEditingSim((current) =>
                      current
                        ? { ...current, region: event.target.value as SimRegion }
                        : current,
                    )
                  }
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-300/60"
                >
                  <option value="egypt">{isAr ? "مصر" : "Egypt"}</option>
                  <option value="ksa">{isAr ? "السعودية" : "KSA"}</option>
                </select>
              </label>

              <label className="text-sm text-slate-200">
                {isAr ? "رقم الخط" : "Phone number"}
                <input
                  value={editingSim.phoneNumber}
                  onChange={(event) =>
                    setEditingSim((current) =>
                      current ? { ...current, phoneNumber: event.target.value } : current,
                    )
                  }
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 font-mono text-slate-100 outline-none transition focus:border-cyan-300/60"
                />
              </label>

              <label className="text-sm text-slate-200">
                <span className="inline-flex items-center gap-2">
                  <Clock3 className="h-4 w-4 text-cyan-300" />
                  {isAr ? "التاريخ" : "Date"}
                </span>
                <input
                  type="date"
                  value={editingSim.registeredAt}
                  onChange={(event) =>
                    setEditingSim((current) =>
                      current ? { ...current, registeredAt: event.target.value } : current,
                    )
                  }
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-300/60"
                />
              </label>

              <label className="text-sm text-slate-200">
                {isAr ? "عدد الدقائق المستخدمة" : "Used minutes"}
                <input
                  type="number"
                  min={0}
                  value={editingSim.usedMinutes}
                  onChange={(event) =>
                    setEditingSim((current) =>
                      current
                        ? { ...current, usedMinutes: Number(event.target.value || 0) }
                        : current,
                    )
                  }
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 font-mono text-slate-100 outline-none transition focus:border-cyan-300/60"
                />
              </label>

              <label className="text-sm text-slate-200 md:col-span-2">
                {isAr ? "الباقة على الخط" : "Package"}
                <input
                  value={editingSim.packageName}
                  onChange={(event) =>
                    setEditingSim((current) =>
                      current ? { ...current, packageName: event.target.value } : current,
                    )
                  }
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-300/60"
                />
              </label>

              <label className="text-sm text-slate-200 md:col-span-2">
                {isAr ? "ملاحظات" : "Notes"}
                <textarea
                  value={editingSim.note ?? ""}
                  onChange={(event) =>
                    setEditingSim((current) =>
                      current ? { ...current, note: event.target.value } : current,
                    )
                  }
                  rows={3}
                  className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-300/60"
                />
              </label>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setEditingSim(null)}
                className="rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-2.5 text-sm text-slate-200 transition hover:bg-white/10"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
              <button
                type="button"
                onClick={saveEditedSim}
                className="rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-2.5 text-sm font-semibold text-emerald-50 shadow-[0_0_24px_rgba(16,185,129,0.18)] transition hover:-translate-y-0.5 hover:bg-emerald-500/25"
              >
                <span className="inline-flex items-center gap-2">
                  <Save className="h-4 w-4" />
                  {isAr ? "حفظ التعديل" : "Save changes"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
