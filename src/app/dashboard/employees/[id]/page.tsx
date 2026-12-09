"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import {
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Cpu,
  Headphones,
  KeyRound,
  Laptop,
  Loader2,
  Mail,
  PackageCheck,
  Pencil,
  Phone,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UserRound,
  AlertCircle,
  CheckCircle,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import {
  IT_ACCESS_ASSIGNMENTS_KEY,
  itAccessEntries,
  type ITAccessAssignment,
} from "@/data/itAccessData";
import { verifyAdminGate } from "@/lib/admin-gate";
import {
  emptyEmployeeAccessPermissions,
  INFRASTRUCTURE_ACCESS_OPTIONS,
  normalizeEmployeeAccessPermissions,
  SOCIAL_MEDIA_OPTIONS,
  TECHNICAL_ACCESS_CLOUD_OPTIONS,
  TOOLS_OPTIONS,
  type EmployeeAccessPermissions,
} from "@/lib/employee-access-permissions";
import { logAdminActivity } from "@/lib/admin-activity-client";

type ContactRow = {
  type: string;
  value: string;
};

type EmployeeProfile = {
  id: number;
  full_name: string;
  job_title: string | null;
  avatar_url: string | null;
  department_id: number | null;
  emails: ContactRow[] | null;
  phones: ContactRow[] | null;
  whatsapps: ContactRow[] | null;
};

type EmployeeAsset = {
  id: number;
  name?: string | null;
  asset_name?: string | null;
  title?: string | null;
  asset_tag?: string | null;
  tag?: string | null;
  category?: string | null;
  type?: string | null;
  serial_number?: string | null;
  serial?: string | null;
  technical_specs?: string | null;
  specs?: string | null;
};

type TicketTimelineItem = {
  id: string | number;
  created_at: string;
  title: string;
  status: "completed" | "pending";
};

type TemporaryCustody = {
  id: number;
  employee_id: number;
  asset_id: number;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  duration_hours: number | null;
  status: "نشط" | "تم الإرجاع";
  returned_at: string | null;
  source_type?: string;
  source_employee_id?: number | null;
  created_by: string;
  created_at: string;
  assets?: {
    id: number;
    name: string | null;
    asset_tag: string | null;
    serial_number: string | null;
  } | null;
};

type VodafoneLine = {
  id: string;
  phone_number: string;
  package_type: string | null;
  package_price: number | null;
};

type TabKey = "assets" | "access" | "timeline" | "temporary";

const fallbackTickets: TicketTimelineItem[] = [
  {
    id: "mock-1",
    created_at: "2026-06-01",
    title: "تحديث رامات اللابتوب",
    status: "completed",
  },
  {
    id: "mock-2",
    created_at: "2026-06-05",
    title: "تفعيل حساب VPN",
    status: "completed",
  },
  {
    id: "mock-3",
    created_at: "2026-06-10",
    title: "مراجعة صلاحيات البريد والشيرد درايف",
    status: "pending",
  },
];

const tabs: { key: TabKey; label: string; icon: typeof PackageCheck }[] = [
  { key: "assets", label: "العهدة والأصول الرقمية", icon: PackageCheck },
  { key: "access", label: "الاشتراكات والصلاحيات", icon: ShieldCheck },
  { key: "timeline", label: "سجل الدعم الفني والجدول الزمني", icon: CalendarClock },
  { key: "temporary", label: "العهد المؤقتة", icon: Clock },
];

function safeContacts(value: unknown): ContactRow[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((row) => row && typeof row === "object")
    .map((row) => {
      const typedRow = row as Partial<ContactRow>;
      return {
        type: String(typedRow.type ?? ""),
        value: String(typedRow.value ?? ""),
      };
    })
    .filter((row) => row.value);
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}

function contactLabel(type: string) {
  const labels: Record<string, string> = {
    company: "شركة",
    gmail: "شخصي",
    eg: "مصر",
    sa: "السعودية",
    ae: "الإمارات",
  };

  return labels[type] ?? type;
}

function AssetIcon({ category }: { category: string }) {
  const normalized = category.toLowerCase();
  const Icon = normalized.includes("phone")
    ? Smartphone
    : normalized.includes("head")
      ? Headphones
      : normalized.includes("server") || normalized.includes("cpu")
        ? Cpu
        : Laptop;

  return <Icon className="h-5 w-5" />;
}

function CountdownTimer({ endDate, endTime, status }: { endDate: string; endTime: string; status: string }) {
  const [remaining, setRemaining] = useState({ hours: 0, minutes: 0, seconds: 0 });
  const [isExpired, setIsExpired] = useState(false);

  useEffect(() => {
    if (status !== "نشط") return;

    const updateCountdown = () => {
      const endDateTime = new Date(`${endDate}T${endTime}`);
      const now = new Date();
      const diff = endDateTime.getTime() - now.getTime();

      if (diff <= 0) {
        setIsExpired(true);
        setRemaining({ hours: 0, minutes: 0, seconds: 0 });
      } else {
        setIsExpired(false);
        const totalSeconds = Math.floor(diff / 1000);
        const hours = Math.floor(totalSeconds / 3600);
        const minutes = Math.floor((totalSeconds % 3600) / 60);
        const seconds = totalSeconds % 60;
        setRemaining({ hours, minutes, seconds });
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [endDate, endTime, status]);

  if (status !== "نشط") return null;

  if (isExpired) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-red-300/40 bg-red-500/10 px-3 py-2">
        <AlertCircle className="h-4 w-4 animate-pulse text-red-400" />
        <span className="text-sm font-semibold text-red-100">منتهية - متأخرة ⚠️</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-amber-300/40 bg-amber-500/10 px-3 py-2 font-mono text-sm font-semibold text-amber-100">
      <Clock className="h-4 w-4" />
      <span>[ {String(remaining.hours).padStart(2, "0")} : {String(remaining.minutes).padStart(2, "0")} : {String(remaining.seconds).padStart(2, "0")} ]</span>
    </div>
  );
}

export default function EmployeeProfilePage() {
  const params = useParams<{ id: string }>();
  const employeeId = params?.id;
  const [employee, setEmployee] = useState<EmployeeProfile | null>(null);
  const [assets, setAssets] = useState<EmployeeAsset[]>([]);
  const [vodafoneLines, setVodafoneLines] = useState<VodafoneLine[]>([]);
  const [tickets, setTickets] = useState<TicketTimelineItem[]>(fallbackTickets);
  const [temporaryCustodies, setTemporaryCustodies] = useState<TemporaryCustody[]>([]);
  const [activeTab, setActiveTab] = useState<TabKey>("assets");
  const [isLoading, setIsLoading] = useState(true);
  const [isReturning, setIsReturning] = useState<number | null>(null);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [sharedAccessAssignments, setSharedAccessAssignments] = useState<ITAccessAssignment[]>([]);
  const [accessPermissions, setAccessPermissions] = useState<EmployeeAccessPermissions>(
    emptyEmployeeAccessPermissions(),
  );
  const [isSavingAccess, setIsSavingAccess] = useState(false);
  const [isAdminUser, setIsAdminUser] = useState(false);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 2800);
  };

  useEffect(() => {
    setIsAdminUser(window.localStorage.getItem("user_role") === "admin");
  }, []);

  useEffect(() => {
    if (!employeeId) return;

    const fetchProfile = async () => {
      setIsLoading(true);

      const [employeeResult, assetsResult, vodafoneLinesResult, ticketsResult, custodiesResult] = await Promise.all([
        fetch(`/api/employees?resource=profile&id=${encodeURIComponent(String(employeeId))}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.employee, error: j.employee ? null : { message: "not found" } }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
        fetch(`/api/assets?employee_id=${encodeURIComponent(String(employeeId))}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.assets as EmployeeAsset[], error: null }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
        fetch(
          `/api/invoices/vodafone?resource=employee-lines&employee_id=${encodeURIComponent(
            String(employeeId),
          )}`,
        ).then(async (r) => {
          const j = await r.json().catch(() => ({}));
          return r.ok && j.ok
            ? { data: j.lines as VodafoneLine[], error: null }
            : { data: null, error: { message: j.error || "load failed" } };
        }),
        fetch(
          `/api/employees?resource=legacy-tickets&employee_id=${encodeURIComponent(
            String(employeeId),
          )}`,
        ).then(async (r) => {
          const j = await r.json().catch(() => ({}));
          return r.ok && j.ok
            ? { data: j.tickets as TicketTimelineItem[], error: null }
            : { data: null, error: { message: j.error || "load failed" } };
        }),
        fetch(`/api/custodies?employee_id=${encodeURIComponent(String(employeeId))}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.custodies as TemporaryCustody[], error: null }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
      ]);

      if (!employeeResult.error) {
        const profile = employeeResult.data as EmployeeProfile & {
          access_permissions?: unknown;
        };
        setEmployee(profile);
        setAccessPermissions(
          normalizeEmployeeAccessPermissions(profile.access_permissions),
        );
      }

      if (!assetsResult.error) {
        setAssets((assetsResult.data as EmployeeAsset[]) ?? []);
      }

      if (!vodafoneLinesResult.error) {
        setVodafoneLines((vodafoneLinesResult.data as VodafoneLine[]) ?? []);
      }

      if (!ticketsResult.error && ticketsResult.data?.length) {
        setTickets(
          ticketsResult.data.map((ticket: any) => ({
            id: ticket.id,
            created_at: ticket.created_at,
            title: ticket.title ?? "طلب دعم فني",
            status:
              String(ticket.status ?? "").toLowerCase().includes("pend")
                ? "pending"
                : "completed",
          }))
        );
      }

      if (!custodiesResult.error && custodiesResult.data?.length) {
        setTemporaryCustodies((custodiesResult.data as TemporaryCustody[]) ?? []);
      }

      setIsLoading(false);
    };

    void fetchProfile();
  }, [employeeId]);

  useEffect(() => {
    if (!employeeId) return;

    const loadSharedAccess = () => {
      try {
        const stored = localStorage.getItem(IT_ACCESS_ASSIGNMENTS_KEY);
        const parsed = stored ? JSON.parse(stored) : [];
        setSharedAccessAssignments(
          Array.isArray(parsed)
            ? parsed.filter((item) => String(item.employeeId) === String(employeeId))
            : []
        );
      } catch {
        setSharedAccessAssignments([]);
      }
    };

    loadSharedAccess();
    window.addEventListener("it-access-assignments-updated", loadSharedAccess);

    return () => {
      window.removeEventListener("it-access-assignments-updated", loadSharedAccess);
    };
  }, [employeeId]);

  const emails = useMemo(() => safeContacts(employee?.emails), [employee]);
  const phones = useMemo(() => safeContacts(employee?.phones), [employee]);
  const whatsapps = useMemo(() => safeContacts(employee?.whatsapps), [employee]);
  const sharedAccessEntries = useMemo(() => {
    const ids = new Set(sharedAccessAssignments.map((item) => item.accessId));
    return itAccessEntries.filter((entry) => ids.has(entry.id));
  }, [sharedAccessAssignments]);

  const copySharedAccessValue = async (value: string) => {
    if (!value) return;
    await navigator.clipboard.writeText(value);
    showToast("success", "تم نسخ بيانات الصلاحية");
  };

  const toggleMultiOption = (
    key: "tools" | "technicalAccessCloud" | "infrastructureAccess" | "socialMedia",
    option: string,
  ) => {
    setAccessPermissions((prev) => {
      const current = prev[key];
      const next = current.includes(option)
        ? current.filter((item) => item !== option)
        : [...current, option];
      return { ...prev, [key]: next };
    });
  };

  const requireAdminPassword = async (actionLabel: string) => {
    const password = window.prompt(
      `للـ${actionLabel} أدخل كلمة سر الأدمن فقط`,
    );
    if (!(await verifyAdminGate(password))) {
      showToast("error", "كلمة سر الأدمن غير صحيحة.");
      return false;
    }
    return true;
  };

  const handleSaveAccessPermissions = async () => {
    if (!employeeId) return;

    const payload = normalizeEmployeeAccessPermissions({
      ...accessPermissions,
      adc: {
        enabled: accessPermissions.adc.enabled,
        username: accessPermissions.adc.enabled
          ? accessPermissions.adc.username.trim()
          : "",
      },
      openVpn: {
        enabled: accessPermissions.openVpn.enabled,
        username: accessPermissions.openVpn.enabled
          ? accessPermissions.openVpn.username.trim()
          : "",
      },
    });

    if (payload.adc.enabled && !payload.adc.username) {
      showToast("error", "أدخل اسم المستخدم على الدومين عند تفعيل ADC.");
      return;
    }
    if (payload.openVpn.enabled && !payload.openVpn.username) {
      showToast("error", "أدخل اسم المستخدم عند تفعيل Open VPN Profile.");
      return;
    }

    setIsSavingAccess(true);
    let error: { message?: string } | null = null;
    try {
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id: employeeId,
          patch: { access_permissions: payload },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) error = { message: data?.error || "save failed" };
    } catch (e) {
      error = { message: e instanceof Error ? e.message : "save failed" };
    }
    setIsSavingAccess(false);

    if (error) {
      showToast(
        "error",
        `تعذر حفظ الصلاحيات. تأكد من تشغيل supabase/employee_access_permissions.sql — ${error.message}`,
      );
      return;
    }

    setAccessPermissions(payload);
    showToast("success", "تم حفظ الاشتراكات والصلاحيات على ملف الموظف.");
    void logAdminActivity({
      action_type: "update",
      entity_type: "employee_access",
      entity_label: employee?.full_name || String(employeeId),
      summary_ar: `تحديث صلاحيات الموظف: ${employee?.full_name || employeeId}`,
      summary_en: `Updated employee access permissions: ${employee?.full_name || employeeId}`,
    });
  };

  const handleClearAccessSection = async (
    section:
      | "adc"
      | "tools"
      | "openVpn"
      | "technicalAccessCloud"
      | "infrastructureAccess"
      | "socialMedia",
  ) => {
    if (!isAdminUser) {
      showToast("error", "المسح متاح للأدمن فقط.");
      return;
    }
    if (!(await requireAdminPassword("مسح هذا القسم"))) return;

    setAccessPermissions((prev) => {
      if (section === "adc") return { ...prev, adc: { enabled: false, username: "" } };
      if (section === "openVpn") {
        return { ...prev, openVpn: { enabled: false, username: "" } };
      }
      return { ...prev, [section]: [] };
    });
    showToast("success", "تم مسح القسم. اضغط حفظ لتثبيت التغيير.");
  };

  const handleClearAllAccessPermissions = async () => {
    if (!isAdminUser) {
      showToast("error", "المسح متاح للأدمن فقط.");
      return;
    }
    if (!(await requireAdminPassword("مسح كل الصلاحيات"))) return;
    setAccessPermissions(emptyEmployeeAccessPermissions());
    showToast("success", "تم تفريغ كل الأقسام. اضغط حفظ لتثبيت التغيير.");
  };

  const handleReturnCustody = useCallback(
    async (custodyId: number, assetId: number, sourceType?: string, sourceEmployeeId?: number | null) => {
      setIsReturning(custodyId);

      try {
        const now = new Date().toISOString();

        const custodyRes = await fetch("/api/custodies", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "update",
            id: custodyId,
            payload: { status: "تم الإرجاع", returned_at: now },
          }),
        });
        const custodyJson = await custodyRes.json().catch(() => ({}));
        if (!custodyRes.ok || !custodyJson.ok) {
          throw new Error(custodyJson.error || "custody update failed");
        }

        let assetUpdate: any = {
          status: "في المخزن",
          employee_id: null,
        };

        if (sourceType === "employee" && sourceEmployeeId) {
          assetUpdate.employee_id = sourceEmployeeId;
        }

        const assetRes = await fetch("/api/assets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "update", id: assetId, payload: assetUpdate }),
        });
        const assetJson = await assetRes.json().catch(() => ({}));
        if (!assetRes.ok || !assetJson.ok) {
          throw new Error(assetJson.error || "asset update failed");
        }

        showToast("success", "تم إرجاع العهدة بنجاح 🟢");
        setTemporaryCustodies((prev) =>
          prev.map((c) => (c.id === custodyId ? { ...c, status: "تم الإرجاع", returned_at: now } : c))
        );
      } catch (error) {
        console.error("Return custody error:", error);
        showToast("error", "فشل في إرجاع العهدة");
      } finally {
        setIsReturning(null);
      }
    },
    []
  );

  if (isLoading) {
    return (
      <div className="glass-panel flex h-72 items-center justify-center rounded-3xl">
        <Loader2 className="h-8 w-8 animate-spin text-cyan-300" />
      </div>
    );
  }

  if (!employee) {
    return (
      <div className="glass-panel rounded-3xl p-8 text-center text-sm text-red-100">
        تعذر تحميل ملف الموظف.
      </div>
    );
  }

  const tempCustodyCount = temporaryCustodies.length;

  return (
    <div className="space-y-6 text-right" dir="rtl">
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_10%,rgba(34,211,238,0.16),transparent_32%),radial-gradient(circle_at_85%_30%,rgba(168,85,247,0.14),transparent_30%)]" />
        <div className="relative z-10 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="relative">
              <div className="absolute inset-0 animate-pulse rounded-full bg-cyan-300/30 blur-2xl" />
              {employee.avatar_url ? (
                <img
                  src={employee.avatar_url}
                  alt={employee.full_name}
                  className="relative h-28 w-28 rounded-full border border-cyan-300/40 object-cover shadow-[0_0_35px_rgba(34,211,238,0.25)]"
                />
              ) : (
                <div className="relative flex h-28 w-28 items-center justify-center rounded-full border border-cyan-300/40 bg-cyan-500/15 text-3xl font-bold text-cyan-100 shadow-[0_0_35px_rgba(34,211,238,0.25)]">
                  {initials(employee.full_name)}
                </div>
              )}
            </div>

            <div>
              <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                <Sparkles className="h-3.5 w-3.5" />
                Employee Lifecycle Core
              </p>
              <h1 className="neon-title text-2xl font-bold text-slate-50 sm:text-4xl">
                {employee.full_name}
              </h1>
              <p className="mt-2 text-sm text-slate-300">
                {employee.job_title ?? "بدون مسمى وظيفي"}
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                {[...emails, ...phones, ...whatsapps].slice(0, 6).map((contact, index) => (
                  <span
                    key={`${contact.type}-${index}`}
                    className="rounded-full border border-white/10 bg-slate-950/45 px-3 py-1 text-xs text-slate-100 backdrop-blur-md"
                  >
                    {contactLabel(contact.type)}: {contact.value}
                  </span>
                ))}
                {vodafoneLines.map((line) => (
                  <span
                    key={line.id}
                    className="rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100 backdrop-blur-md"
                  >
                    Vodafone: {line.phone_number} | {line.package_type ?? "No package"}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <button className="self-start rounded-xl border border-cyan-300/35 bg-cyan-500/10 p-3 text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.2)] transition hover:bg-cyan-500/20 lg:self-center">
            <Pencil className="h-5 w-5" />
          </button>
        </div>
      </section>

      <section className="glass-panel rounded-3xl p-4">
        <div className="grid gap-2 rounded-2xl border border-white/10 bg-slate-950/45 p-1 lg:inline-grid lg:grid-cols-4">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.key;
            const count = tab.key === "temporary" ? tempCustodyCount : undefined;

            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`rounded-xl px-4 py-2 text-sm transition ${
                  isActive
                    ? "border border-cyan-300/45 bg-cyan-500/20 text-cyan-50 shadow-[0_0_22px_rgba(34,211,238,0.22)]"
                    : "border border-transparent text-slate-300 hover:bg-white/5 hover:text-white"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon className="h-4 w-4" />
                  {tab.label}
                  {count !== undefined && (
                    <span className="rounded-full bg-slate-950/60 px-2 py-0.5 text-[11px]">{count}</span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <AnimatePresence mode="wait">
        {activeTab === "assets" && (
          <motion.section
            key="assets"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="grid gap-4 xl:grid-cols-2"
          >
            {assets.length ? (
              assets.map((asset) => {
                const category = asset.category ?? asset.type ?? "أصل تقني";
                return (
                  <div
                    key={asset.id}
                    className="glass-card rounded-2xl p-5 backdrop-blur-md"
                  >
                    <div className="mb-4 flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 p-3 text-cyan-100">
                          <AssetIcon category={category} />
                        </div>
                        <div>
                          <h3 className="font-semibold text-slate-50">
                            {asset.name ?? asset.asset_name ?? asset.title ?? "أصل تقني"}
                          </h3>
                          <p className="text-xs text-slate-400">{category}</p>
                        </div>
                      </div>
                      <button className="rounded-lg border border-red-400/35 bg-red-500/10 p-2 text-red-200 transition hover:bg-red-500/20">
                        <RotateCcw className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
                        <p className="text-xs text-slate-400">Asset Tag</p>
                        <p className="mt-1 text-cyan-100">
                          {asset.asset_tag ?? asset.tag ?? "-"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
                        <p className="text-xs text-slate-400">Serial Number</p>
                        <p className="mt-1 text-slate-100">
                          {asset.serial_number ?? asset.serial ?? "-"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
                        <p className="text-xs text-slate-400">Category</p>
                        <p className="mt-1 text-slate-100">{category}</p>
                      </div>
                    </div>

                    <p className="mt-4 rounded-xl border border-white/10 bg-slate-950/35 p-3 text-sm leading-6 text-slate-200">
                      {asset.technical_specs ?? asset.specs ?? "لا توجد مواصفات مسجلة"}
                    </p>
                  </div>
                );
              })
            ) : (
              <div className="glass-panel rounded-3xl border-dashed p-8 text-center text-sm text-slate-300 xl:col-span-2">
                لا توجد عهد مسجلة لهذا الموظف.
              </div>
            )}
          </motion.section>
        )}

        {activeTab === "access" && (
          <motion.section
            key="access"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-sm">
              <div>
                <p className="text-xs font-black uppercase tracking-[0.16em] text-sky-800">
                  Employee Access Profile
                </p>
                <h3 className="mt-1 text-lg font-black text-slate-950">
                  الاشتراكات والصلاحيات
                </h3>
              </div>
              <div className="flex flex-wrap gap-2">
                {isAdminUser && (
                  <button
                    type="button"
                    onClick={handleClearAllAccessPermissions}
                    className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-bold text-rose-800 transition hover:bg-rose-100"
                  >
                    <Trash2 className="h-4 w-4" />
                    مسح الكل (أدمن)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveAccessPermissions()}
                  disabled={isSavingAccess}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:bg-sky-700 disabled:opacity-60"
                >
                  {isSavingAccess ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  حفظ على ملف الموظف
                </button>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {/* 1. ADC */}
              <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sky-800">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-black text-slate-950">1. ADC</h3>
                  </div>
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={() => handleClearAccessSection("adc")}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                      title="مسح القسم"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <label className="block text-xs font-bold text-slate-600">الحالة</label>
                <select
                  value={accessPermissions.adc.enabled ? "enabled" : "disabled"}
                  onChange={(event) =>
                    setAccessPermissions((prev) => ({
                      ...prev,
                      adc: {
                        enabled: event.target.value === "enabled",
                        username:
                          event.target.value === "enabled" ? prev.adc.username : "",
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
                >
                  <option value="disabled">غير مفعل</option>
                  <option value="enabled">مفعل</option>
                </select>
                {accessPermissions.adc.enabled && (
                  <label className="mt-3 block text-xs font-bold text-slate-600">
                    اسم اليوزر على الدومين
                    <input
                      value={accessPermissions.adc.username}
                      onChange={(event) =>
                        setAccessPermissions((prev) => ({
                          ...prev,
                          adc: { ...prev.adc, username: event.target.value },
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
                      placeholder="domain\\username"
                    />
                  </label>
                )}
              </div>

              {/* 2. Tools */}
              <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="rounded-xl border border-violet-200 bg-violet-50 p-3 text-violet-800">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-black text-slate-950">2. Tools</h3>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      يمكن اختيار أكثر من أداة
                    </p>
                  </div>
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={() => handleClearAccessSection("tools")}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                  {TOOLS_OPTIONS.map((option) => {
                    const checked = accessPermissions.tools.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold ${
                          checked ? "bg-violet-100 text-violet-950" : "text-slate-700 hover:bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMultiOption("tools", option)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        {option}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 3. Open VPN Profile */}
              <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
                      <BadgeCheck className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-black text-slate-950">
                      3. Open VPN Profile
                    </h3>
                  </div>
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={() => handleClearAccessSection("openVpn")}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <label className="block text-xs font-bold text-slate-600">الحالة</label>
                <select
                  value={accessPermissions.openVpn.enabled ? "enabled" : "disabled"}
                  onChange={(event) =>
                    setAccessPermissions((prev) => ({
                      ...prev,
                      openVpn: {
                        enabled: event.target.value === "enabled",
                        username:
                          event.target.value === "enabled"
                            ? prev.openVpn.username
                            : "",
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
                >
                  <option value="disabled">غير مفعل</option>
                  <option value="enabled">مفعل</option>
                </select>
                {accessPermissions.openVpn.enabled && (
                  <label className="mt-3 block text-xs font-bold text-slate-600">
                    اسم المستخدم
                    <input
                      value={accessPermissions.openVpn.username}
                      onChange={(event) =>
                        setAccessPermissions((prev) => ({
                          ...prev,
                          openVpn: { ...prev.openVpn, username: event.target.value },
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900"
                      placeholder="vpn.username"
                    />
                  </label>
                )}
              </div>

              {/* 4. Technical Access Cloud */}
              <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-3 text-cyan-800">
                      <Cloud className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-black text-slate-950">
                      4. Technical Access Cloud
                    </h3>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      اختيار متعدد
                    </p>
                  </div>
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={() => handleClearAccessSection("technicalAccessCloud")}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                  {TECHNICAL_ACCESS_CLOUD_OPTIONS.map((option) => {
                    const checked = accessPermissions.technicalAccessCloud.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold ${
                          checked ? "bg-cyan-100 text-cyan-950" : "text-slate-700 hover:bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleMultiOption("technicalAccessCloud", option)
                          }
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        {option}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 5. Infrastructure / Technical Access */}
              <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
                      <Cpu className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-black text-slate-950">
                      5. Technical Access Cloud
                    </h3>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      Infrastructure — اختيار متعدد
                    </p>
                  </div>
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={() => handleClearAccessSection("infrastructureAccess")}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                  {INFRASTRUCTURE_ACCESS_OPTIONS.map((option) => {
                    const checked = accessPermissions.infrastructureAccess.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold ${
                          checked ? "bg-amber-100 text-amber-950" : "text-slate-700 hover:bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            toggleMultiOption("infrastructureAccess", option)
                          }
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        {option}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* 6. Social Media */}
              <div className="rounded-2xl border border-slate-200 bg-white/95 p-5 shadow-sm">
                <div className="mb-4 flex items-start justify-between gap-3">
                  <div>
                    <div className="rounded-xl border border-pink-200 bg-pink-50 p-3 text-pink-800">
                      <UserRound className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-base font-black text-slate-950">
                      6. Social Media
                    </h3>
                    <p className="mt-1 text-xs font-medium text-slate-500">
                      اختيار متعدد
                    </p>
                  </div>
                  {isAdminUser && (
                    <button
                      type="button"
                      onClick={() => handleClearAccessSection("socialMedia")}
                      className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2">
                  {SOCIAL_MEDIA_OPTIONS.map((option) => {
                    const checked = accessPermissions.socialMedia.includes(option);
                    return (
                      <label
                        key={option}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm font-semibold ${
                          checked ? "bg-pink-100 text-pink-950" : "text-slate-700 hover:bg-white"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleMultiOption("socialMedia", option)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        {option}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            {sharedAccessEntries.length > 0 && (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {sharedAccessEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="glass-card rounded-2xl border-cyan-300/25 p-5 shadow-[0_0_28px_rgba(34,211,238,0.12)]"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="rounded-xl border border-cyan-300/25 bg-cyan-500/10 p-3 text-cyan-100">
                        <KeyRound className="h-5 w-5" />
                      </div>
                      <span className="rounded-full border border-emerald-300/35 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                        Shared IT Access
                      </span>
                    </div>
                    <h3 className="mt-4 line-clamp-2 font-semibold text-slate-50">
                      {entry.title}
                    </h3>
                    <p className="mt-2 text-xs text-cyan-200">{entry.category}</p>
                    <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-slate-950/35 p-3">
                      <div>
                        <p className="text-[11px] uppercase tracking-[0.16em] text-slate-500">
                          Username
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <p className="min-w-0 truncate font-mono text-xs text-slate-100">
                            {entry.username || "N/A"}
                          </p>
                          {entry.username ? (
                            <button
                              type="button"
                              onClick={() => copySharedAccessValue(entry.username)}
                              className="rounded-lg border border-cyan-300/25 bg-cyan-500/10 p-1.5 text-cyan-100 transition hover:bg-cyan-500/20"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                      <div>
                        <p className="text-[11px] uppercase tracking-[0.16em] text-slate-500">
                          Password
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <p className="min-w-0 break-all font-mono text-xs font-semibold text-emerald-100">
                            {entry.password || "N/A"}
                          </p>
                          {entry.password ? (
                            <button
                              type="button"
                              onClick={() => copySharedAccessValue(entry.password)}
                              className="rounded-lg border border-emerald-300/25 bg-emerald-500/10 p-1.5 text-emerald-100 transition hover:bg-emerald-500/20"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    {entry.endpoint ? (
                      <p className="mt-3 truncate font-mono text-xs text-slate-400">
                        {entry.endpoint}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </motion.section>
        )}

        {activeTab === "timeline" && (
          <motion.section
            key="timeline"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="glass-panel rounded-3xl p-6"
          >
            <div className="relative space-y-5 before:absolute before:right-4 before:top-2 before:h-[calc(100%-1rem)] before:w-px before:bg-cyan-300/25">
              {tickets.map((ticket, index) => (
                <motion.div
                  key={ticket.id}
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.08 }}
                  className="relative pr-10"
                >
                  <span
                    className={`absolute right-0 top-1 flex h-8 w-8 items-center justify-center rounded-full border ${
                      ticket.status === "completed"
                        ? "border-emerald-300/45 bg-emerald-500/15 text-emerald-100"
                        : "border-amber-300/45 bg-amber-500/15 text-amber-100"
                    }`}
                  >
                    {ticket.status === "completed" ? (
                      <CheckCircle2 className="h-4 w-4" />
                    ) : (
                      <CalendarClock className="h-4 w-4" />
                    )}
                  </span>
                  <div className="rounded-2xl border border-white/10 bg-slate-950/35 p-4 backdrop-blur-md">
                    <p className="text-xs text-cyan-200">{formatDate(ticket.created_at)}</p>
                    <h3 className="mt-1 font-semibold text-slate-50">{ticket.title}</h3>
                    <p className="mt-2 text-sm text-slate-300">
                      {ticket.status === "completed" ? "Completed 🟢" : "Pending 🟡"}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.section>
        )}

        {activeTab === "temporary" && (
          <motion.section
            key="temporary"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="glass-panel rounded-3xl overflow-hidden border border-white/10 bg-slate-950/35 backdrop-blur-xl"
          >
            {temporaryCustodies.length ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px] border-collapse text-right text-sm">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.03] text-xs text-slate-300">
                      <th className="px-6 py-4 font-medium">الأصل</th>
                      <th className="px-6 py-4 font-medium">كود الأصل</th>
                      <th className="px-6 py-4 font-medium">الرقم التسلسلي</th>
                      <th className="px-6 py-4 font-medium">البداية</th>
                      <th className="px-6 py-4 font-medium">النهاية</th>
                      <th className="px-6 py-4 font-medium">الحالة</th>
                      <th className="px-6 py-4 font-medium">الإجراء</th>
                    </tr>
                  </thead>
                  <tbody>
                    {temporaryCustodies.map((custody) => {
                      const asset = custody.assets;
                      const isActive = custody.status === "نشط";

                      return (
                        <motion.tr
                          key={custody.id}
                          layout
                          className="border-b border-white/5 text-xs transition hover:bg-cyan-400/[0.04]"
                        >
                          <td className="px-6 py-4 font-semibold text-slate-100">{asset?.name || "-"}</td>
                          <td className="px-6 py-4 text-cyan-200">{asset?.asset_tag || "-"}</td>
                          <td className="px-6 py-4 font-mono text-slate-300">{asset?.serial_number || "-"}</td>
                          <td className="px-6 py-4 text-slate-300">
                            {custody.start_date} {custody.start_time}
                          </td>
                          <td className="px-6 py-4 text-slate-300">
                            {custody.end_date} {custody.end_time}
                          </td>
                          <td className="px-6 py-4">
                            {isActive ? (
                              <CountdownTimer
                                endDate={custody.end_date}
                                endTime={custody.end_time}
                                status={custody.status}
                              />
                            ) : (
                              <div className="flex items-center gap-2 rounded-lg border border-emerald-300/40 bg-emerald-500/10 px-3 py-2 w-fit">
                                <CheckCircle className="h-4 w-4 text-emerald-400" />
                                <span className="text-xs font-semibold text-emerald-100">تم التسليم 🟢</span>
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            {isActive ? (
                              <button
                                onClick={() =>
                                  handleReturnCustody(
                                    custody.id,
                                    custody.asset_id,
                                    custody.source_type,
                                    custody.source_employee_id
                                  )
                                }
                                disabled={isReturning === custody.id}
                                className="rounded-lg border border-emerald-300/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/25 disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
                              >
                                {isReturning === custody.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  "تأكيد الإرجاع"
                                )}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">
                                تم الإرجاع في: {new Date(custody.returned_at!).toLocaleString("ar-EG")}
                              </span>
                            )}
                          </td>
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-10 text-center text-sm text-slate-300">
                لا توجد عهد مؤقتة لهذا الموظف
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className={`fixed bottom-5 left-5 z-[60] rounded-xl border px-4 py-2 text-sm shadow-[0_0_25px_rgba(2,132,199,0.24)] ${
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
