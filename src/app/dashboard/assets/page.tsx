"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Boxes,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cpu,
  Database,
  DollarSign,
  Factory,
  FileText,
  HardDrive,
  Laptop,
  Loader2,
  MapPin,
  PackageCheck,
  PackageOpen,
  Pencil,
  Plus,
  Printer,
  Save,
  Search,
  ShieldCheck,
  Smartphone,
  UserPlus,
  UserRound,
  Wifi,
  X,
  XCircle,
  FileDown,
  ReceiptText,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  assetCategoryKeys,
  assetCategoryPrefixes,
  fullAssetCatalog,
  getAssetCategoryLabel,
  getAssetManufacturers,
  getAssetModels,
  getCategoryKeyForSave,
  getLegacyModelSpecs,
  resolveAssetCategoryKey,
} from "@/lib/asset-catalog";
import {
  calculateCustomSpecsModifier,
  getDepreciatedPrice,
} from "@/lib/price-estimator";
import { verifyAdminGate } from "@/lib/admin-gate";
import { logAdminActivity } from "@/lib/admin-activity-client";
import {
  assetLifecycleEventLabel,
  fetchAssetLifecycleEvents,
  formatAssetLifecycleDateTime,
  logAssetLifecycleEvent,
  type AssetLifecycleEvent,
} from "@/lib/asset-lifecycle";
import InteractiveTiltCard from "../../../components/interactive-tilt-card";
import { useLanguage } from "@/context/LanguageContext";

type Department = {
  id?: number;
  name?: string | null;
};

type Employee = {
  id?: number;
  full_name?: string | null;
  job_title?: string | null;
  email?: string | null;
  departments?: Department | Department[] | null;
};

type Asset = {
  id: number;
  name?: string | null;
  asset_name?: string | null;
  title?: string | null;
  asset_tag?: string | null;
  tag?: string | null;
  serial_number?: string | null;
  serial?: string | null;
  category?: string | null;
  type?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  manufacturer_model?: string | null;
  technical_specs?: string | null;
  specs?: string | null;
  warranty_end?: string | null;
  warranty_expiry?: string | null;
  purchase_cost?: number | string | null;
  cost?: number | string | null;
  warehouse_location?: string | null;
  location?: string | null;
  warehouse?: string | null;
  status?: string | null;
  employee_id?: number | null;
  assigned_to?: number | null;
  assigned_at?: string | null;
  purchase_date?: string | null;
  updated_at?: string | null;
  employees?: Employee | Employee[] | null;
};

type NormalizedAsset = Asset & {
  displayName: string;
  displaySerial: string;
  displayTag: string;
  displayCategory: string;
  displayStatus: string;
  displayLocation: string;
  displayManufacturerModel: string;
  displaySpecs: string;
  displayWarranty: string | null;
  displayPurchaseCost: number | null;
  employeeName: string;
  employeeTitle: string;
  departmentName: string;
  isAssigned: boolean;
};

type AssetFormData = {
  asset_name: string;
  asset_tag: string;
  serial_number: string;
  category: string;
  manufacturer: string;
  model: string;
  technical_specs: string;
  warranty_end: string;
  purchase_cost: string;
  warehouse_location: string;
};

type TabKey = "inventory" | "custody" | "temporary" | "disbursement";
type Toast = { type: "success" | "error"; message: string } | null;
type ValuationEstimate = ReturnType<typeof getDepreciatedPrice>;
type SourceType = "warehouse" | "employee";

type TemporaryCustody = {
  id: number;
  employee_id: number;
  asset_id: number;
  source_type: 'warehouse' | 'employee';
  source_employee_id?: number | null;
  start_date: string;
  start_time: string;
  end_date: string;
  end_time: string;
  duration_hours?: number | null;
  status?: string;
  returned_at?: string | null;
  created_by: string;
  created_at: string;
  employees?: Employee | null;
  assets?: Asset | null;
};

type DisbursementRequest = {
  id: string;
  created_at: string;
  disbursement_type: string;
  applicant_name: string;
  job_title: string;
  manager_name: string;
  amount_number: number;
  amount_words: string;
  description: string;
  beneficiary_name?: string | null;
  beneficiary_department?: string | null;
  currency?: string | null;
  status: string;
};

type DisbursementFormData = {
  disbursement_type: string;
  applicant_name: string;
  job_title: string;
  beneficiary_employee_id: string;
  beneficiary_department_id: string;
  beneficiary_name: string;
  beneficiary_department: string;
  beneficiary_scope: "employee" | "department";
  currency: string;
  amount_number: string;
  amount_words: string;
  description: string;
};

const initialForm: AssetFormData = {
  asset_name: "",
  asset_tag: "",
  serial_number: "",
  category: "",
  manufacturer: "",
  model: "",
  technical_specs: "",
  warranty_end: "",
  purchase_cost: "",
  warehouse_location: "",
};

const fieldClass =
  "cyber-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm text-start";

const hardwareCategories = assetCategoryKeys;

const disbursementApplicants = [
  { name: "المهندس سمير", jobTitle: "IT Engineer" },
  { name: "المهندس محمد", jobTitle: "IT Engineer" },
  { name: "يحي", jobTitle: "IT Support Specialist" },
];

const initialDisbursementForm: DisbursementFormData = {
  disbursement_type: "نقداً",
  applicant_name: "المهندس سمير",
  job_title: "IT Engineer",
  beneficiary_employee_id: "",
  beneficiary_department_id: "",
  beneficiary_name: "",
  beneficiary_department: "",
  beneficiary_scope: "employee",
  currency: "EGP",
  amount_number: "",
  amount_words: "",
  description: "",
};

const assetCategoryPrefixMap: Record<string, string> = {
  ...assetCategoryPrefixes,
  "أجهزة لابتوب (Laptops)": "LAP",
  "أجهزة موبايل / تابلت (Mobiles & Tablets)": "MOB",
  "أجهزة كمبيوتر مكتبي / Workstations (Desktop PCs)": "PC",
};

const statusStyles: Record<string, string> = {
  active: "border-emerald-300/45 bg-emerald-500/15 text-emerald-100",
  available: "border-cyan-300/45 bg-cyan-500/15 text-cyan-100",
  assigned: "border-blue-300/45 bg-blue-500/15 text-blue-100",
  maintenance: "border-amber-300/45 bg-amber-500/15 text-amber-100",
  retired: "border-red-300/45 bg-red-500/15 text-red-100",
};

const ledNodes = Array.from({ length: 154 }, (_, index) => ({
  id: index,
  delay: `${(index % 19) * 0.09}s`,
  opacity: 0.28 + ((index * 13) % 55) / 100,
  pulse: index % 7 === 0 ? "animate-ping" : "",
  color:
    index % 11 === 0
      ? "bg-emerald-300"
      : index % 5 === 0
        ? "bg-blue-300"
        : "bg-cyan-300",
}));

const normalizeText = (value: string) =>
  value
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();

const getEmployee = (asset: Asset) =>
  Array.isArray(asset.employees) ? asset.employees[0] : asset.employees;

const getDepartment = (employee?: Employee | null) =>
  Array.isArray(employee?.departments)
    ? employee?.departments[0]
    : employee?.departments;

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
};

const formatMoney = (value: number | null) => {
  if (value === null || Number.isNaN(value)) return "-";

  return new Intl.NumberFormat("ar-EG", {
    style: "currency",
    currency: "EGP",
    maximumFractionDigits: 0,
  }).format(value);
};

const currencyLabels: Record<string, string> = {
  EGP: "جنيه مصري",
  USD: "دولار أمريكي",
  SAR: "ريال سعودي",
  EUR: "يورو",
};

const arabicOnes = [
  "",
  "واحد",
  "اثنان",
  "ثلاثة",
  "أربعة",
  "خمسة",
  "ستة",
  "سبعة",
  "ثمانية",
  "تسعة",
  "عشرة",
  "أحد عشر",
  "اثنا عشر",
  "ثلاثة عشر",
  "أربعة عشر",
  "خمسة عشر",
  "ستة عشر",
  "سبعة عشر",
  "ثمانية عشر",
  "تسعة عشر",
];

const arabicTens = [
  "",
  "",
  "عشرون",
  "ثلاثون",
  "أربعون",
  "خمسون",
  "ستون",
  "سبعون",
  "ثمانون",
  "تسعون",
];

const arabicHundreds = [
  "",
  "مائة",
  "مائتان",
  "ثلاثمائة",
  "أربعمائة",
  "خمسمائة",
  "ستمائة",
  "سبعمائة",
  "ثمانمائة",
  "تسعمائة",
];

const wordsUnderThousand = (value: number): string => {
  const hundred = Math.floor(value / 100);
  const remainder = value % 100;
  const parts: string[] = [];

  if (hundred) parts.push(arabicHundreds[hundred]);
  if (remainder) {
    if (remainder < 20) {
      parts.push(arabicOnes[remainder]);
    } else {
      const ten = Math.floor(remainder / 10);
      const one = remainder % 10;
      parts.push(one ? `${arabicOnes[one]} و${arabicTens[ten]}` : arabicTens[ten]);
    }
  }

  return parts.join(" و");
};

const numberToArabicWords = (rawAmount: string, currency: string) => {
  const amount = Math.floor(Number(rawAmount || 0));
  if (!amount || Number.isNaN(amount)) return "";

  const thousands = Math.floor(amount / 1000);
  const remainder = amount % 1000;
  const parts: string[] = [];

  if (thousands) {
    if (thousands === 1) parts.push("ألف");
    else if (thousands === 2) parts.push("ألفان");
    else parts.push(`${wordsUnderThousand(thousands)} ألف`);
  }

  if (remainder) parts.push(wordsUnderThousand(remainder));

  return `# ${parts.join(" و")} ${currencyLabels[currency] ?? currency} فقط لا غير #`;
};

const resolveStatus = (status?: string | null) => {
  const value = (status ?? "available").toLowerCase();
  if (value.includes("عهدة") || value.includes("مسلم")) return "assigned";
  if (value.includes("مخزن") || value.includes("متاح")) return "available";
  if (value.includes("assign") || value.includes("custody")) return "assigned";
  if (value.includes("maint")) return "maintenance";
  if (value.includes("retir") || value.includes("inactive")) return "retired";
  if (value.includes("active")) return "active";
  return "available";
};

const statusLabel = (status: string) => {
  const labels: Record<string, string> = {
    active: "نشط",
    available: "متاح بالمخزن",
    assigned: "عهدة مسلمة",
    maintenance: "تحت الصيانة",
    retired: "خارج الخدمة",
  };

  return labels[status] ?? status;
};

function LedIntegrityGrid() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
      <div className="absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.07)_1px,transparent_1px)] bg-[size:28px_28px]" />
      <div
        className="absolute inset-0 grid gap-3 p-5 opacity-70"
        style={{ gridTemplateColumns: "repeat(auto-fit, minmax(10px, 1fr))" }}
      >
        {ledNodes.map((node) => (
          <span
            key={node.id}
            style={{ animationDelay: node.delay, opacity: node.opacity }}
            className={`h-1.5 w-1.5 rounded-full shadow-[0_0_12px_currentColor] ${node.color} ${node.pulse}`}
          />
        ))}
      </div>
      <motion.div
        className="absolute left-0 right-0 h-16 bg-gradient-to-b from-cyan-300/20 via-emerald-300/10 to-transparent"
        animate={{ y: ["-20%", "720%"] }}
        transition={{ duration: 7.5, repeat: Infinity, ease: "linear" }}
      />
    </div>
  );
}

function AssetIcon({ category }: { category: string }) {
  const normalized = category.toLowerCase();
  const Icon = normalized.includes("phone")
    ? Smartphone
    : normalized.includes("network") || normalized.includes("router")
      ? Wifi
      : normalized.includes("storage") || normalized.includes("disk")
        ? HardDrive
        : normalized.includes("server") || normalized.includes("cpu")
          ? Cpu
          : Laptop;

  return <Icon className="h-5 w-5" />;
}

export default function AssetsPage() {
  const { t, language } = useLanguage();
  const isArabic = language === "ar";
  const pageDir = isArabic ? "rtl" : "ltr";
  const tableTextClass = isArabic ? "text-right" : "text-left";
  const edgeStartClass = isArabic ? "right-3" : "left-3";
  const inputSearchPadding = isArabic ? "pr-8 pl-2" : "pl-8 pr-2";
  const assetStatusLabel = (status?: string | null) => {
    const semantic = resolveStatus(status);
    if (semantic === "assigned") return isArabic ? "عهدة مسلمة" : "Assigned";
    if (semantic === "maintenance") return isArabic ? "تحت الصيانة" : "Maintenance";
    if (semantic === "retired") return isArabic ? "خارج الخدمة" : "Retired";
    if (semantic === "active") return isArabic ? "نشط" : "Active";
    return isArabic ? "متاح بالمخزن" : "Available in Warehouse";
  };
  const [assets, setAssets] = useState<Asset[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAssigningCustody, setIsAssigningCustody] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [isReturning, setIsReturning] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("inventory");
  const [query, setQuery] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [showTempCustodyModal, setShowTempCustodyModal] = useState(false);
  const [isDisbursementModalOpen, setIsDisbursementModalOpen] = useState(false);
  const [temporaryCustodies, setTemporaryCustodies] = useState<TemporaryCustody[]>([]);
  const [disbursementRequests, setDisbursementRequests] = useState<DisbursementRequest[]>([]);
  const [hoveredDisbursement, setHoveredDisbursement] = useState<DisbursementRequest | null>(null);
  const [isSavingDisbursement, setIsSavingDisbursement] = useState(false);
  const [liveNow, setLiveNow] = useState(new Date());
  const [disbursementForm, setDisbursementForm] =
    useState<DisbursementFormData>(initialDisbursementForm);
  const [beneficiaryDepartmentPicker, setBeneficiaryDepartmentPicker] =
    useState<Department | null>(null);
  const isAdminUser = currentUserRole === "admin";
  const [tempFormData, setTempFormData] = useState({
    employee_id: "",
    source_type: "warehouse" as SourceType,
    asset_id: "",
    source_employee_id: "",
    end_date: "",
    end_time: "",
  });
  const [startDateTime, setStartDateTime] = useState({ date: "", time: "" });
  const [selectedAssetDetails, setSelectedAssetDetails] =
    useState<NormalizedAsset | null>(null);
  const [assetLifecycleEvents, setAssetLifecycleEvents] = useState<
    AssetLifecycleEvent[]
  >([]);
  const [isLoadingAssetLifecycle, setIsLoadingAssetLifecycle] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const [selectedAvailableAssetId, setSelectedAvailableAssetId] = useState("");
  const [formData, setFormData] = useState<AssetFormData>(initialForm);
  const [editingAssetId, setEditingAssetId] = useState<number | null>(null);
  const [isGeneratingAssetTag, setIsGeneratingAssetTag] = useState(false);
  const [valuationEstimate, setValuationEstimate] =
    useState<ValuationEstimate | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 2800);
  };

  // --- server-only table access (anon revoked) via dedicated routes ---
  type ApiErr = { message: string } | null;
  const apiPost = async (url: string, body: unknown): Promise<{ error: ApiErr; data: any }> => {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json().catch(() => ({}));
      return {
        error: res.ok && j?.ok ? null : { message: j?.error || `request failed (${res.status})` },
        data: j,
      };
    } catch (e) {
      return { error: { message: e instanceof Error ? e.message : "request failed" }, data: null };
    }
  };
  const apiAssetCreate = (payload: Record<string, unknown>) =>
    apiPost("/api/assets", { action: "create", payload });
  const apiAssetUpdate = (id: number, payload: Record<string, unknown>) =>
    apiPost("/api/assets", { action: "update", id, payload });
  const apiAssetDelete = (id: number) => apiPost("/api/assets", { action: "delete", id });
  const apiCustodyCreate = (payload: Record<string, unknown>) =>
    apiPost("/api/custodies", { action: "create", payload });
  const apiCustodyUpdate = (id: number, payload: Record<string, unknown>) =>
    apiPost("/api/custodies", { action: "update", id, payload });
  const apiCustodyDelete = (id: number) => apiPost("/api/custodies", { action: "delete", id });

  const resolveEmployeeLabel = useCallback(
    (employeeId?: number | null) => {
      if (!employeeId) return null;
      const employee = employees.find((item) => Number(item.id) === Number(employeeId));
      return employee?.full_name?.trim() || `#${employeeId}`;
    },
    [employees],
  );

  const openAssetDetails = useCallback((asset: NormalizedAsset) => {
    setSelectedAssetDetails(asset);
  }, []);

  useEffect(() => {
    if (!selectedAssetDetails?.id) {
      setAssetLifecycleEvents([]);
      setIsLoadingAssetLifecycle(false);
      return;
    }

    let cancelled = false;
    setIsLoadingAssetLifecycle(true);

    void fetchAssetLifecycleEvents(selectedAssetDetails.id).then((events) => {
      if (cancelled) return;
      setAssetLifecycleEvents(events);
      setIsLoadingAssetLifecycle(false);
    });

    return () => {
      cancelled = true;
    };
  }, [selectedAssetDetails?.id]);

  const calculateDurationHours = () => {
    if (tempFormData.end_date && tempFormData.end_time && startDateTime.date && startDateTime.time) {
      const start = new Date(`${startDateTime.date}T${startDateTime.time}`);
      const end = new Date(`${tempFormData.end_date}T${tempFormData.end_time}`);
      const diffMs = end.getTime() - start.getTime();
      const hours = Math.round(diffMs / (1000 * 60 * 60) * 10) / 10;
      return hours > 0 ? hours : 0;
    }
    return 0;
  };

  const fetchTemporaryCustodies = useCallback(async () => {
    try {
      const res = await fetch("/api/custodies");
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.ok) {
        setTemporaryCustodies((payload.custodies as TemporaryCustody[]) ?? []);
      }
    } catch (error) {
      console.error("Temporary custodies fetch error:", error);
    }
  }, []);

  const fetchDisbursementRequests = useCallback(async () => {
    try {
      const res = await fetch("/api/disbursements");
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok) {
        console.error("Disbursement requests fetch error:", payload?.error);
        return;
      }
      setDisbursementRequests((payload.requests as DisbursementRequest[]) ?? []);
    } catch (error) {
      console.error("Disbursement requests fetch error:", error);
    }
  }, []);

  const handleDisbursementApplicantChange = (name: string) => {
    const applicant = disbursementApplicants.find((item) => item.name === name);
    setDisbursementForm((current) => ({
      ...current,
      applicant_name: name,
      job_title: applicant?.jobTitle ?? current.job_title,
    }));
  };

  useEffect(() => {
    setCurrentUserRole(window.localStorage.getItem("user_role"));
  }, []);

  const resetDisbursementForm = () => {
    setDisbursementForm(initialDisbursementForm);
    setBeneficiaryDepartmentPicker(null);
  };

  const employeesInPickerDepartment = useMemo(() => {
    if (!beneficiaryDepartmentPicker?.id) return [];

    return employees.filter((employee) => {
      const department = getDepartment(employee);
      return Number(department?.id) === Number(beneficiaryDepartmentPicker.id);
    });
  }, [beneficiaryDepartmentPicker, employees]);

  const handleBeneficiaryEmployeeSelect = (employeeId: string) => {
    if (!employeeId) {
      setDisbursementForm((current) => ({
        ...current,
        beneficiary_employee_id: "",
        beneficiary_name: "",
        beneficiary_scope: "employee",
      }));
      return;
    }

    const employee = employees.find((item) => String(item.id) === employeeId);
    const department = getDepartment(employee);

    setDisbursementForm((current) => ({
      ...current,
      beneficiary_employee_id: employeeId,
      beneficiary_department_id: department?.id ? String(department.id) : "",
      beneficiary_name: employee?.full_name ?? "",
      beneficiary_department: department?.name ?? "",
      beneficiary_scope: "employee",
    }));
  };

  const handleBeneficiaryDepartmentSelect = (departmentId: string) => {
    if (!departmentId) {
      setDisbursementForm((current) => ({
        ...current,
        beneficiary_department_id: "",
        beneficiary_department: "",
      }));
      return;
    }

    const department = departments.find((item) => String(item.id) === departmentId);

    setDisbursementForm((current) => ({
      ...current,
      beneficiary_department_id: departmentId,
      beneficiary_department: department?.name ?? "",
      beneficiary_employee_id: "",
      beneficiary_name: "",
      beneficiary_scope: "department",
    }));
    setBeneficiaryDepartmentPicker(department ?? null);
  };

  const confirmWholeBeneficiaryDepartment = () => {
    if (!beneficiaryDepartmentPicker) return;

    setDisbursementForm((current) => ({
      ...current,
      beneficiary_department_id: beneficiaryDepartmentPicker.id
        ? String(beneficiaryDepartmentPicker.id)
        : current.beneficiary_department_id,
      beneficiary_department: beneficiaryDepartmentPicker.name ?? current.beneficiary_department,
      beneficiary_employee_id: "",
      beneficiary_name: "",
      beneficiary_scope: "department",
    }));
    setBeneficiaryDepartmentPicker(null);
  };

  const updateDisbursementStatus = async (
    requestId: string,
    status: "Approved" | "Rejected"
  ) => {
    if (!isAdminUser) {
      showToast(
        "error",
        isArabic
          ? "تغيير حالة طلب الصرف متاح للأدمن فقط."
          : "Only admin can change disbursement request status."
      );
      return;
    }

    const { error } = await apiPost("/api/disbursements", {
      action: "updateStatus",
      id: requestId,
      status,
    });

    if (error) {
      showToast(
        "error",
        isArabic
          ? `تعذر تحديث حالة الطلب: ${error.message}`
          : `Unable to update request status: ${error.message}`
      );
      return;
    }

    showToast(
      "success",
      status === "Approved"
        ? isArabic
          ? "تمت الموافقة على طلب الصرف."
          : "Disbursement request approved."
        : isArabic
          ? "تم رفض طلب الصرف."
          : "Disbursement request rejected."
    );
    void fetchDisbursementRequests();
  };

  const deleteDisbursementRequest = async (request: DisbursementRequest) => {
    if (!isAdminUser) {
      showToast(
        "error",
        isArabic
          ? "الحذف متاح للأدمن فقط."
          : "Only admin can delete disbursement requests."
      );
      return;
    }

    const password = window.prompt(
      isArabic
        ? "أدخل كلمة سر الأدمن لمسح طلب الصرف"
        : "Enter admin password to delete this disbursement request"
    );

    if (!(await verifyAdminGate(password))) {
      showToast(
        "error",
        isArabic ? "كلمة سر الأدمن غير صحيحة." : "Invalid admin password."
      );
      return;
    }

    const confirmed = window.confirm(
      isArabic
        ? `تأكيد مسح طلب الصرف الخاص بـ ${request.applicant_name}؟`
        : `Confirm deleting ${request.applicant_name}'s disbursement request?`
    );
    if (!confirmed) return;

    const { error } = await apiPost("/api/disbursements", {
      action: "delete",
      id: request.id,
    });

    if (error) {
      showToast(
        "error",
        isArabic
          ? `تعذر مسح طلب الصرف: ${error.message}`
          : `Unable to delete request: ${error.message}`
      );
      return;
    }

    showToast(
      "success",
      isArabic ? "تم مسح طلب الصرف بنجاح." : "Disbursement request deleted."
    );
    void fetchDisbursementRequests();
  };

  const printDisbursementRequest = (request: Partial<DisbursementRequest>) => {
    const createdAt = request.created_at
      ? new Date(request.created_at)
      : liveNow;
    const printable = window.open("", "_blank", "width=980,height=1200");
    if (!printable) return;

    printable.document.write(`
      <html lang="ar" dir="rtl">
        <head>
          <title>طلب صرف</title>
          <style>
            * { box-sizing: border-box; }
            body { font-family: Arial, sans-serif; color: #000; background: #fff; padding: 24px; }
            .sheet { border: 2px solid #111; padding: 18px; }
            h1 { text-align: center; margin: 0 0 18px; font-size: 24px; }
            .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 0; border: 1px solid #111; }
            .cell { min-height: 48px; border: 1px solid #111; padding: 10px; font-size: 14px; }
            .full { grid-column: 1 / -1; }
            .notice { border: 2px solid #111; padding: 12px; margin: 14px 0; font-weight: 700; line-height: 1.8; }
            .signatures { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0; margin-top: 18px; border: 1px solid #111; }
            .signature { min-height: 135px; border: 1px solid #111; padding: 10px; font-weight: 700; }
            .muted { font-weight: 400; margin-top: 12px; line-height: 1.7; }
            @media print { body { padding: 0; } .sheet { border-width: 1px; } }
          </style>
        </head>
        <body>
          <div class="sheet">
            <h1>طلب صرف (نقداً/شيك/عهدة)</h1>
            <div class="grid">
              <div class="cell">التاريخ والوقت: ${createdAt.toLocaleString("ar-EG")}</div>
              <div class="cell">المدير المباشر / مدير الإدارة: ${request.manager_name ?? "أحمد عشري"}</div>
              <div class="cell">نوع الصرف: ${request.disbursement_type ?? "-"}</div>
              <div class="cell">مقدم الطلب: ${request.applicant_name ?? "-"}</div>
              <div class="cell">الوظيفة: ${request.job_title ?? "-"}</div>
              <div class="cell">المبلغ رقماً: ${request.amount_number ?? "-"}</div>
              <div class="cell full">المبلغ كتابة: ${request.amount_words ?? "-"}</div>
              <div class="cell full">البيان / تفاصيل الطلب:<br/>${request.description ?? "-"}</div>
            </div>
            <div class="notice">
              قرار إداري هام: يمنع منعاً باتاً شراء أي منتجات تابعة للجهات أو الشركات المرتبطة بالدول الداعمة للعدوان على غزة...
            </div>
            <div class="signatures">
              <div class="signature">مقدم الطلب<div class="muted">الاسم / الوظيفة / التوقيع</div></div>
              <div class="signature">المدير المباشر<div class="muted">مدير الإدارة</div></div>
              <div class="signature">السادة / الإدارة المالية<div class="muted">لا مانع منحه مبلغ / يؤجل</div></div>
              <div class="signature">الإدارة المالية<div class="muted">المراجع الداخلي / اعتماد نائب المدير التنفيذي</div></div>
            </div>
          </div>
          <script>window.print(); window.setTimeout(() => window.close(), 500);</script>
        </body>
      </html>
    `);
    printable.document.close();
  };

  const handleSaveDisbursement = async () => {
    if (
      !disbursementForm.applicant_name ||
      !disbursementForm.job_title ||
      (!disbursementForm.beneficiary_name && !disbursementForm.beneficiary_department) ||
      !disbursementForm.amount_number ||
      !disbursementForm.amount_words ||
      !disbursementForm.description
    ) {
      showToast("error", isArabic ? "يرجى استكمال بيانات طلب الصرف" : "Please complete the disbursement request");
      return;
    }

    setIsSavingDisbursement(true);

    const descriptionWithMeta = [
      `العملة: ${disbursementForm.currency}`,
      `المستفيد / الإدارة المستفيدة: ${
        disbursementForm.beneficiary_scope === "department"
          ? disbursementForm.beneficiary_department
          : disbursementForm.beneficiary_name
      }`,
      disbursementForm.beneficiary_department
        ? `القسم / الإدارة: ${disbursementForm.beneficiary_department}`
        : "",
      "",
      disbursementForm.description,
    ]
      .filter(Boolean)
      .join("\n");

    const basePayload = {
      disbursement_type: disbursementForm.disbursement_type,
      applicant_name: disbursementForm.applicant_name,
      job_title: disbursementForm.job_title,
      manager_name: "أحمد عشري",
      amount_number: Number(disbursementForm.amount_number),
      amount_words: disbursementForm.amount_words,
      description: descriptionWithMeta,
      status: "Pending",
    };

    const extendedPayload = {
      ...basePayload,
      beneficiary_name: disbursementForm.beneficiary_name,
      beneficiary_department: disbursementForm.beneficiary_department || null,
      beneficiary_employee_id: disbursementForm.beneficiary_employee_id
        ? Number(disbursementForm.beneficiary_employee_id)
        : null,
      beneficiary_department_id: disbursementForm.beneficiary_department_id
        ? Number(disbursementForm.beneficiary_department_id)
        : null,
      beneficiary_scope: disbursementForm.beneficiary_scope,
      currency: disbursementForm.currency,
    };

    const { error } = await apiPost("/api/disbursements", {
      action: "create",
      payload: extendedPayload,
      fallback: basePayload,
    });

    setIsSavingDisbursement(false);

        if (error) {
      const errorMessage = error.message || "Unknown database error";
      console.warn("Disbursement insert warning:", errorMessage);
      showToast(
        "error",
        isArabic
          ? `تعذر حفظ طلب الصرف: ${errorMessage}`
          : `Unable to save disbursement request: ${errorMessage}`
      );
      return;
    }

    showToast("success", isArabic ? "تم حفظ وإرسال طلب الصرف" : "Disbursement request saved");
    void logAdminActivity({
      action_type: "create",
      entity_type: "disbursement",
      entity_label: disbursementForm.applicant_name,
      summary_ar: `طلب صرف جديد: ${disbursementForm.applicant_name} — ${Number(disbursementForm.amount_number).toLocaleString("ar-EG")} ${disbursementForm.currency || "EGP"}`,
      summary_en: `New disbursement: ${disbursementForm.applicant_name} — ${Number(disbursementForm.amount_number).toLocaleString("en-US")} ${disbursementForm.currency || "EGP"}`,
      metadata: {
        type: disbursementForm.disbursement_type,
        amount: Number(disbursementForm.amount_number),
      },
    });
    resetDisbursementForm();
    setIsDisbursementModalOpen(false);
    void fetchDisbursementRequests();
  };

  const handleTempCustodySubmit = useCallback(
    async () => {
      if (!tempFormData.employee_id || !tempFormData.asset_id || !tempFormData.end_date || !tempFormData.end_time) {
        showToast(
          "error",
          isArabic ? "يرجى ملء جميع الحقول المطلوبة" : "Please fill all required fields"
        );
        return;
      }

      const computedHours = calculateDurationHours();

      const payload = {
        employee_id: Number(tempFormData.employee_id),
        source_type: tempFormData.source_type,
        asset_id: Number(tempFormData.asset_id),
        start_date: startDateTime.date,
        start_time: startDateTime.time,
        end_date: tempFormData.end_date,
        end_time: tempFormData.end_time,
        duration_hours: parseFloat(computedHours.toString()) || 0,
        created_by: "it.megatrust@gmail.com",
      };

      const { error } = await apiCustodyCreate(payload);

      if (error) {
        console.error("Temp Custody Error Details:", error);
        showToast(
          "error",
          isArabic ? "فشل التسجيل" : "Registration failed"
        );
        return;
      }

      const tempAssetId = Number(tempFormData.asset_id);
      const tempToEmployeeId = Number(tempFormData.employee_id);
      const tempToEmployeeName = resolveEmployeeLabel(tempToEmployeeId);
      const currentTempAsset = assets.find((item) => item.id === tempAssetId);
      const tempFromEmployeeId =
        tempFormData.source_type === "employee"
          ? Number(tempFormData.source_employee_id) ||
            Number(currentTempAsset?.employee_id ?? currentTempAsset?.assigned_to ?? 0) ||
            null
          : Number(currentTempAsset?.employee_id ?? currentTempAsset?.assigned_to ?? 0) || null;
      const tempFromEmployeeName = resolveEmployeeLabel(tempFromEmployeeId);

      if (tempFormData.source_type === "employee") {
        await apiAssetUpdate(tempAssetId, { employee_id: tempToEmployeeId });

        if (tempFromEmployeeId && tempFromEmployeeId !== tempToEmployeeId) {
          void logAssetLifecycleEvent({
            assetId: tempAssetId,
            eventType: "transferred",
            employeeId: tempToEmployeeId,
            employeeName: tempToEmployeeName,
            fromEmployeeId: tempFromEmployeeId,
            fromEmployeeName: tempFromEmployeeName,
            note: isArabic ? "عهدة مؤقتة" : "Temporary custody",
          });
        } else {
          void logAssetLifecycleEvent({
            assetId: tempAssetId,
            eventType: "assigned",
            employeeId: tempToEmployeeId,
            employeeName: tempToEmployeeName,
            note: isArabic ? "عهدة مؤقتة" : "Temporary custody",
          });
        }
      } else {
        void logAssetLifecycleEvent({
          assetId: tempAssetId,
          eventType: "assigned",
          employeeId: tempToEmployeeId,
          employeeName: tempToEmployeeName,
          note: isArabic ? "عهدة مؤقتة من المخزن" : "Temporary custody from warehouse",
        });
      }

      showToast(
        "success",
        isArabic ? "تم تسجيل العهدة المؤقتة بنجاح" : "Temporary custody registered successfully"
      );
      setShowTempCustodyModal(false);
      setTempFormData({
        employee_id: "",
        source_type: "warehouse",
        asset_id: "",
        source_employee_id: "",
        end_date: "",
        end_time: "",
      });
      void fetchTemporaryCustodies();
      void fetchAssets(false);
    },
    [tempFormData, startDateTime, language, assets, isArabic, resolveEmployeeLabel]
  );

  const handleReturnTemporaryCustody = useCallback(
    async (custodyId: number, assetId: number) => {
      setIsReturning(custodyId);
      try {
        const now = new Date().toISOString();

        const { error: custodyError } = await apiCustodyUpdate(custodyId, {
          status: "تم الإرجاع",
          returned_at: now,
        });

        if (custodyError) throw custodyError;

        const currentAsset = assets.find((item) => item.id === assetId);
        const fromEmployeeId = Number(
          currentAsset?.employee_id ?? currentAsset?.assigned_to ?? 0,
        ) || null;
        const fromEmployeeName = resolveEmployeeLabel(fromEmployeeId);

        const { error: assetError } = await apiAssetUpdate(assetId, {
          status: "في المخزن",
          employee_id: null,
        });

        if (assetError) throw assetError;

        void logAssetLifecycleEvent({
          assetId,
          eventType: "returned",
          employeeId: fromEmployeeId,
          employeeName: fromEmployeeName,
          fromEmployeeId,
          fromEmployeeName,
          note: isArabic ? "إرجاع عهدة مؤقتة" : "Temporary custody return",
        });

        showToast("success", isArabic ? "تم إرجاع العهدة بنجاح" : "Temporary custody returned successfully");
        void fetchTemporaryCustodies();
        void fetchAssets(false);
      } catch (error) {
        console.error("Return temporary custody error:", error);
        showToast("error", isArabic ? "فشل في إرجاع العهدة المؤقتة" : "Failed to return temporary custody");
      } finally {
        setIsReturning(null);
      }
    },
    [assets, isArabic, resolveEmployeeLabel]
  );

  const handleDeleteTemporaryCustody = useCallback(
    async (custody: TemporaryCustody) => {
      const employee = Array.isArray(custody.employees)
        ? custody.employees[0]
        : custody.employees;
      const asset = Array.isArray(custody.assets) ? custody.assets[0] : custody.assets;
      const password = window.prompt(
        isArabic
          ? `للمسح النهائي لعهدة "${asset?.name || custody.asset_id}" الخاصة بـ "${employee?.full_name || custody.employee_id}" أدخل كلمة سر الأدمن`
          : `Enter admin password to permanently delete this temporary custody record`
      );

      if (!(await verifyAdminGate(password))) {
        showToast(
          "error",
          isArabic
            ? "كلمة سر الأدمن غير صحيحة. لم يتم مسح العهدة."
            : "Invalid admin password. Custody was not deleted."
        );
        return;
      }

      const confirmed = window.confirm(
        isArabic
          ? "تأكيد المسح النهائي؟ سيتم حذف سجل العهدة المؤقتة وتحديث حالة الأصل إذا كانت العهدة نشطة."
          : "Confirm permanent deletion? The temporary custody record will be deleted and the asset status will be updated if active."
      );
      if (!confirmed) return;

      try {
        const isActive =
          custody.status === "نشط" ||
          custody.status === "Ù†Ø´Ø·" ||
          custody.status?.toLowerCase() === "active";

        if (isActive) {
          const assetPayload =
            custody.source_type === "employee" && custody.source_employee_id
              ? {
                  status: "عهدة",
                  employee_id: custody.source_employee_id,
                }
              : {
                  status: "في المخزن",
                  employee_id: null,
                };

          const { error: assetError } = await apiAssetUpdate(custody.asset_id, assetPayload);

          if (assetError) throw assetError;
        }

        const { error } = await apiCustodyDelete(custody.id);

        if (error) throw error;

        showToast(
          "success",
          isArabic
            ? "تم مسح العهدة المؤقتة بنجاح."
            : "Temporary custody deleted successfully."
        );
        void fetchTemporaryCustodies();
        void fetchAssets(false);
      } catch (error) {
        console.error("Delete temporary custody error:", error);
        showToast(
          "error",
          isArabic
            ? "تعذر مسح العهدة المؤقتة من قاعدة البيانات."
            : "Unable to delete temporary custody."
        );
      }
    },
    [isArabic]
  );

  const printTempCustody = useCallback((custody: TemporaryCustody) => {
    const employee = Array.isArray(custody.employees)
      ? custody.employees[0]
      : custody.employees;
    const asset = Array.isArray(custody.assets)
      ? custody.assets[0]
      : custody.assets;

    const printContent = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <style>
          @media print {
            body { margin: 0; padding: 20px; font-family: Arial, sans-serif; }
            .receipt { max-width: 800px; margin: 0 auto; border: 2px solid #000; padding: 30px; }
            .header { text-align: center; border-bottom: 3px solid #0ea5e9; padding-bottom: 20px; margin-bottom: 20px; }
            .title { font-size: 24px; font-weight: bold; margin-bottom: 10px; }
            .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 15px; margin: 20px 0; }
            .info-item { padding: 10px; border: 1px solid #ccc; }
            .label { font-weight: bold; color: #666; }
            .signatures { margin-top: 60px; }
            .sig-line { border-top: 1px solid #000; margin: 40px 20px 10px; padding-top: 10px; }
          }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <div class="title">إيصال عهدة مؤقتة</div>
            <div>Mega Trust Group - IT Enterprise ERP</div>
          </div>
          <div class="info-grid">
            <div class="info-item"><span class="label">الموظف:</span> ${
      employee?.full_name || "-"
    }</div>
            <div class="info-item"><span class="label">الأصل:</span> ${
      asset?.name || "-"
    }</div>
            <div class="info-item"><span class="label">كود الأصل:</span> ${
      asset?.asset_tag || "-"
    }</div>
            <div class="info-item"><span class="label">Serial:</span> ${
      asset?.serial_number || "-"
    }</div>
            <div class="info-item"><span class="label">تاريخ البداية:</span> ${
      custody.start_date
    } ${custody.start_time}</div>
            <div class="info-item"><span class="label">تاريخ النهاية:</span> ${
      custody.end_date
    } ${custody.end_time}</div>
            <div class="info-item"><span class="label">المدة:</span> ${
      custody.duration_hours || 0
    } ساعة</div>
            <div class="info-item"><span class="label">المصدر:</span> ${
      custody.source_type === "warehouse"
        ? "من المخزن"
        : "من موظف آخر"
    }</div>
          </div>
          <div class="signatures">
            <div class="sig-line">توقيع مسؤول الـ IT: it.megatrust@gmail.com</div>
            <div class="sig-line">توقيع مدير قسم الـ IT: ................................</div>
            <div class="sig-line">توقيع الموظف المستلم: ${
      employee?.full_name || "................................"
    }</div>
          </div>
        </div>
      </body>
      </html>
    `;

    const printWindow = window.open("", "", "width=800,height=600");
    if (printWindow) {
      printWindow.document.write(printContent);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        printWindow.print();
        printWindow.close();
      }, 250);
    }
  }, []);

  const exportPDFReport = useCallback(async () => {
    setIsExportingPDF(true);

    try {
      const html2pdf = (await import("html2pdf.js")).default;

      const currentDate = new Date().toLocaleDateString(
        language === "ar" ? "ar-EG" : "en-US",
        {
          year: "numeric",
          month: "long",
          day: "numeric",
        }
      );

      const pdfContent = `
        <!DOCTYPE html>
        <html dir="${language === "ar" ? "rtl" : "ltr"}" lang="${
        language === "ar" ? "ar" : "en"
      }">
        <head>
          <meta charset="UTF-8">
          <style>
            * {
              margin: 0;
              padding: 0;
              box-sizing: border-box;
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Arial', sans-serif;
              background: #ffffff;
              color: #1e293b;
              padding: 20px;
              line-height: 1.6;
            }
            .header {
              display: flex;
              justify-content: space-between;
              align-items: flex-start;
              margin-bottom: 30px;
              padding-bottom: 20px;
              border-bottom: 3px solid #0ea5e9;
            }
            .header-left, .header-right {
              flex: 1;
            }
            .header-right {
              text-align: ${language === "ar" ? "right" : "left"};
            }
            .header-left {
              text-align: ${language === "ar" ? "left" : "right"};
            }
            .company-name {
              font-size: 24px;
              font-weight: 700;
              color: #0f172a;
              margin-bottom: 5px;
            }
            .system-label {
              font-size: 12px;
              color: #64748b;
              text-transform: uppercase;
              letter-spacing: 1px;
            }
            .doc-title {
              font-size: 20px;
              font-weight: 700;
              color: #0f172a;
              margin-bottom: 5px;
            }
            .doc-date {
              font-size: 12px;
              color: #64748b;
            }
            .metrics-grid {
              display: grid;
              grid-template-columns: repeat(3, 1fr);
              gap: 15px;
              margin-bottom: 30px;
            }
            .metric-box {
              background: linear-gradient(135deg, #f1f5f9 0%, #e2e8f0 100%);
              border: 2px solid #cbd5e1;
              border-radius: 8px;
              padding: 15px;
              text-align: center;
            }
            .metric-label {
              font-size: 11px;
              color: #64748b;
              text-transform: uppercase;
              margin-bottom: 8px;
              font-weight: 600;
            }
            .metric-value {
              font-size: 32px;
              font-weight: 700;
              color: #0f172a;
            }
            .data-table {
              width: 100%;
              border-collapse: collapse;
              margin-top: 20px;
              font-size: 10px;
            }
            .data-table thead {
              background: linear-gradient(135deg, #1e293b 0%, #334155 100%);
              color: #ffffff;
            }
            .data-table th {
              padding: 12px 8px;
              text-align: ${language === "ar" ? "right" : "left"};
              font-weight: 600;
              border: 1px solid #475569;
            }
            .data-table td {
              padding: 10px 8px;
              border: 1px solid #cbd5e1;
              text-align: ${language === "ar" ? "right" : "left"};
            }
            .data-table tbody tr:nth-child(even) {
              background-color: #f8fafc;
            }
            .data-table tbody tr:nth-child(odd) {
              background-color: #ffffff;
            }
            .status-badge {
              display: inline-block;
              padding: 4px 10px;
              border-radius: 12px;
              font-size: 9px;
              font-weight: 600;
              text-transform: uppercase;
            }
            .status-available {
              background: #d1fae5;
              color: #065f46;
            }
            .status-assigned {
              background: #dbeafe;
              color: #1e40af;
            }
            .status-maintenance {
              background: #fef3c7;
              color: #92400e;
            }
            .footer {
              margin-top: 30px;
              padding-top: 15px;
              border-top: 2px solid #e2e8f0;
              text-align: center;
              font-size: 10px;
              color: #64748b;
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="header-right">
              <div class="company-name">Mega Trust Group | ميجا تراست</div>
              <div class="system-label">IT Enterprise ERP - Ops Matrix</div>
            </div>
            <div class="header-left">
              <div class="doc-title">${
                language === "ar"
                  ? "تقرير جرد الأصول والمخازن"
                  : "ITAM Inventory Audit Report"
              }</div>
              <div class="doc-date">${
                language === "ar" ? "تاريخ الإصدار" : "Generated"
              }: ${currentDate}</div>
            </div>
          </div>

          <div class="metrics-grid">
            <div class="metric-box">
              <div class="metric-label">${
                language === "ar" ? "إجمالي الأصول" : "Total Assets"
              }</div>
              <div class="metric-value">${normalizedAssets.length}</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">${
                language === "ar" ? "العهد النشطة" : "Active Custodies"
              }</div>
              <div class="metric-value">${custodyAssets.length}</div>
            </div>
            <div class="metric-box">
              <div class="metric-label">${
                language === "ar"
                  ? "متاح بالمخزن"
                  : "Available in Warehouse"
              }</div>
              <div class="metric-value">${inventoryAssets.length}</div>
            </div>
          </div>

          <table class="data-table">
            <thead>
              <tr>
                <th>${language === "ar" ? "كود الأصل" : "Asset Tag"}</th>
                <th>${language === "ar" ? "اسم الأصل" : "Asset Name"}</th>
                <th>${
                  language === "ar"
                    ? "الرقم التسلسلي"
                    : "Serial Number"
                }</th>
                <th>${language === "ar" ? "التصنيف" : "Category"}</th>
                <th>${language === "ar" ? "الحالة" : "Status"}</th>
                <th>${
                  language === "ar" ? "الموظف المستلم" : "Custodian"
                }</th>
              </tr>
            </thead>
            <tbody>
              ${normalizedAssets
                .map(
                  (asset) => `
                <tr>
                  <td><strong>${asset.displayTag}</strong></td>
                  <td>${asset.displayName}</td>
                  <td>${asset.displaySerial}</td>
                  <td>${asset.displayCategory}</td>
                  <td>
                    <span class="status-badge status-${
                      asset.isAssigned ? "assigned" : "available"
                    }">
                      ${
                        asset.isAssigned
                          ? language === "ar"
                            ? "عهدة"
                            : "Assigned"
                          : language === "ar"
                            ? "متاح"
                            : "Available"
                      }
                    </span>
                  </td>
                  <td>${
                    asset.isAssigned
                      ? asset.employeeName
                      : language === "ar"
                        ? "-"
                        : "N/A"
                  }</td>
                </tr>
              `
                )
                .join("")}
            </tbody>
          </table>

          <div class="footer">
            <p>© ${new Date().getFullYear()} Mega Trust Group. ${
        language === "ar"
          ? "جميع الحقوق محفوظة"
          : "All rights reserved"
      }. | ${
        language === "ar"
          ? "سري للغاية"
          : "Confidential"
      }</p>
          </div>
        </body>
        </html>
      `;

      const tempDiv = document.createElement("div");
      tempDiv.innerHTML = pdfContent;
      tempDiv.style.position = "absolute";
      tempDiv.style.left = "-9999px";
      document.body.appendChild(tempDiv);

      const options = {
        margin: 10,
        filename: `inventory_audit_report_${new Date()
          .toISOString()
          .slice(0, 10)}.pdf`,
        image: { type: "jpeg" as const, quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, letterRendering: true },
        jsPDF: { unit: "mm", format: "a4", orientation: "landscape" as const },
      };

      await html2pdf().set(options).from(tempDiv).save();

      document.body.removeChild(tempDiv);

      showToast("success", isArabic ? "تم تصدير تقرير PDF بنجاح" : "PDF report exported successfully");
    } catch (error) {
      console.error("PDF Export Error:", error);
      showToast("error", isArabic ? "حدث خطأ أثناء تصدير PDF" : "Error exporting PDF");
    } finally {
      setIsExportingPDF(false);
    }
  }, [language]);

  const selectedCategory = formData.category;
  const selectedManufacturer = formData.manufacturer;
  const selectedModel = formData.model;

  const availableManufacturers = useMemo(
    () => getAssetManufacturers(selectedCategory),
    [selectedCategory]
  );

  const availableModels = useMemo(
    () => getAssetModels(selectedCategory, selectedManufacturer),
    [selectedCategory, selectedManufacturer]
  );

  useEffect(() => {
    let isCurrent = true;

    const generateAssetTag = async () => {
      if (!showAddModal || editingAssetId || !selectedCategory) {
        setIsGeneratingAssetTag(false);
        if (!editingAssetId) {
          setFormData((prev) => ({ ...prev, asset_tag: "" }));
        }
        return;
      }

      const prefix = assetCategoryPrefixMap[selectedCategory] ?? "AST";
      setIsGeneratingAssetTag(true);
      setFormData((prev) => ({ ...prev, asset_tag: "" }));

      const categoryForCount = getCategoryKeyForSave(selectedCategory);
      let count = 0;
      try {
        const res = await fetch(
          `/api/assets?resource=tag-count&category=${encodeURIComponent(categoryForCount)}`,
        );
        const payload = await res.json().catch(() => null);
        count = payload?.ok ? Number(payload.count || 0) : 0;
      } catch {
        count = 0;
      }

      if (!isCurrent) return;

      const nextNumber = String(count + 1).padStart(3, "0");
      setFormData((prev) => ({
        ...prev,
        asset_tag: `IT-${prefix}-${nextNumber}`,
      }));
      setIsGeneratingAssetTag(false);
    };

    void generateAssetTag();

    return () => {
      isCurrent = false;
    };
  }, [selectedCategory, showAddModal, editingAssetId]);

  const onCategoryChange = (category: string) => {
    setValuationEstimate(null);
    setFormData((prev) => ({
      ...prev,
      category,
      asset_tag: "",
      manufacturer: "",
      model: "",
      asset_name: "",
      technical_specs: "",
      purchase_cost: "",
    }));
  };

  const onManufacturerChange = (manufacturer: string) => {
    setValuationEstimate(null);
    setFormData((prev) => ({
      ...prev,
      manufacturer,
      model: "",
      asset_name: "",
      technical_specs: "",
      purchase_cost: "",
    }));
  };

  const onModelChange = (model: string) => {
    const categoryLabel = getAssetCategoryLabel(selectedCategory);
    const baseModelSpecs = getLegacyModelSpecs(
      selectedCategory,
      selectedManufacturer,
      model,
    );
    const estimate =
      selectedCategory && selectedManufacturer && model
        ? getDepreciatedPrice(
            categoryLabel,
            selectedManufacturer,
            model,
            baseModelSpecs || undefined,
            baseModelSpecs || undefined,
          )
        : null;

    setValuationEstimate(estimate);

    setFormData((prev) => ({
      ...prev,
      model,
      asset_name:
        prev.manufacturer && model ? `${prev.manufacturer} ${model}` : "",
      technical_specs: baseModelSpecs || prev.technical_specs,
      purchase_cost: estimate ? String(estimate.depreciatedPrice) : "",
    }));
  };

  const onTechnicalSpecsChange = (specsText: string) => {
    setFormData((prev) => {
      const categoryLabel = getAssetCategoryLabel(prev.category);
      const baseModelSpecs = getLegacyModelSpecs(
        prev.category,
        prev.manufacturer,
        prev.model,
      );
      const baseEstimate =
        prev.category && prev.manufacturer && prev.model
          ? getDepreciatedPrice(categoryLabel, prev.manufacturer, prev.model)
          : null;

      if (!baseEstimate) {
        setValuationEstimate(null);
        return {
          ...prev,
          technical_specs: specsText,
        };
      }

      const specsModifier = calculateCustomSpecsModifier(
        specsText,
        baseModelSpecs || "",
      );
      const originalPrice = Math.max(
        baseEstimate.originalPrice + specsModifier,
        0
      );
      const depreciatedPrice = originalPrice * 0.6;
      const nextEstimate = {
        ...baseEstimate,
        originalPrice,
        depreciatedPrice,
        formattedOriginal: new Intl.NumberFormat("ar-EG", {
          style: "currency",
          currency: "EGP",
          maximumFractionDigits: 0,
        }).format(originalPrice),
        formattedDepreciated: new Intl.NumberFormat("ar-EG", {
          style: "currency",
          currency: "EGP",
          maximumFractionDigits: 0,
        }).format(depreciatedPrice),
      };

      setValuationEstimate(nextEstimate);

      return {
        ...prev,
        technical_specs: specsText,
        purchase_cost: String(depreciatedPrice),
      };
    });
  };

  const fetchAssets = useCallback(async (showLoader = true) => {
    if (showLoader) setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await fetch("/api/assets?resource=bootstrap");
      const payload = await res.json().catch(() => null);

      if (!res.ok || !payload?.ok) {
        setErrorMessage(isArabic ? "تعذر تحميل بيانات المخازن والعهد." : "Unable to load inventory and custody data.");
        setAssets([]);
      } else {
        const loadedEmployees = (payload.employees as Employee[]) ?? [];
        setEmployees(loadedEmployees);
        setDepartments((payload.departments as Department[]) ?? []);

        const employeesById = new Map(
          loadedEmployees.map((employee) => [employee.id, employee])
        );

        const enrichedAssets = ((payload.assets as Asset[]) ?? []).map(
          (asset) => {
            const employeeId = asset.employee_id ?? asset.assigned_to;
            return {
              ...asset,
              employees:
                asset.employees ??
                (employeeId ? employeesById.get(employeeId) ?? null : null),
            };
          }
        );

        setAssets(enrichedAssets);
      }
    } catch {
      setErrorMessage(isArabic ? "تعذر تحميل بيانات المخازن والعهد." : "Unable to load inventory and custody data.");
      setAssets([]);
    }

    if (showLoader) setIsLoading(false);
  }, []);

  useEffect(() => {
    void fetchAssets();
    void fetchTemporaryCustodies();
    void fetchDisbursementRequests();

    const now = new Date();
    setStartDateTime({
      date: now.toISOString().slice(0, 10),
      time: now.toTimeString().slice(0, 5),
    });

    const liveTimer = window.setInterval(() => setLiveNow(new Date()), 1000);

    // assets / custodies / disbursements are server-only now (anon revoked); poll.
    const pollTimer = window.setInterval(() => {
      void fetchAssets(false);
      void fetchTemporaryCustodies();
      void fetchDisbursementRequests();
    }, 20000);

    return () => {
      window.clearInterval(liveTimer);
      window.clearInterval(pollTimer);
    };
  }, [fetchAssets, fetchTemporaryCustodies, fetchDisbursementRequests]);

  const normalizedAssets = useMemo<NormalizedAsset[]>(
    () =>
      assets.map((asset) => {
        const employee = getEmployee(asset);
        const department = getDepartment(employee);
        const status = resolveStatus(asset.status);
        const isAssigned =
          Boolean(
            asset.employee_id ||
              asset.assigned_to ||
              employee?.full_name
          ) || status === "assigned";
        const purchaseCost = Number(asset.purchase_cost ?? asset.cost);

        return {
          ...asset,
          displayName:
            asset.name ??
            asset.asset_name ??
            asset.title ??
            `أصل رقم ${asset.id}`,
          displaySerial: asset.serial_number ?? asset.serial ?? "-",
          displayTag: asset.asset_tag ?? asset.tag ?? `AST-${asset.id}`,
          displayCategory: asset.category ?? asset.type ?? "معدات تقنية",
          displayStatus: isAssigned ? "assigned" : status,
          displayLocation:
            asset.warehouse_location ??
            asset.location ??
            asset.warehouse ??
            "المخزن الرئيسي",
          displayManufacturerModel:
            asset.manufacturer_model ??
            [asset.manufacturer, asset.model].filter(Boolean).join(" / ") ??
            "-",
          displaySpecs:
            asset.technical_specs ??
            asset.specs ??
            "لم تسجل المواصفات الفنية",
          displayWarranty:
            asset.warranty_end ?? asset.warranty_expiry ?? null,
          displayPurchaseCost: Number.isFinite(purchaseCost)
            ? purchaseCost
            : null,
          employeeName: employee?.full_name ?? "غير مسند",
          employeeTitle: employee?.job_title ?? "بدون مسمى وظيفي",
          departmentName: department?.name ?? "غير محدد",
          isAssigned,
        };
      }),
    [assets]
  );

  const inventoryAssets = useMemo(
    () => normalizedAssets.filter((asset) => !asset.isAssigned),
    [normalizedAssets]
  );

  const custodyAssets = useMemo(
    () => normalizedAssets.filter((asset) => asset.isAssigned),
    [normalizedAssets]
  );

  const filteredAssetsByCustodySource = useMemo(() => {
    if (tempFormData.source_type === "warehouse") {
      return inventoryAssets;
    }
    return custodyAssets;
  }, [tempFormData.source_type, inventoryAssets, custodyAssets]);

  const activeAssets = useMemo(() => {
    if (activeTab === "inventory") return inventoryAssets;
    if (activeTab === "custody") return custodyAssets;
    return [];
  }, [activeTab, inventoryAssets, custodyAssets]);

  const normalizedQuery = normalizeText(query);

  const filteredAssets = useMemo(() => {
    if (!normalizedQuery) return activeAssets;

    return activeAssets.filter((asset) => {
      const searchable = normalizeText(
        [
          asset.employeeName,
          asset.displaySerial,
          asset.displayTag,
          asset.displayName,
          asset.displayManufacturerModel,
          asset.departmentName,
          asset.displayLocation,
        ].join(" ")
      );

      return searchable.includes(normalizedQuery);
    });
  }, [activeAssets, normalizedQuery]);

  const stats = useMemo(
    () => [
      {
        label: t.totalAssets,
        value: normalizedAssets.length,
        icon: Database,
        tone: "text-cyan-200",
      },
      {
        label: t.inWarehouse,
        value: inventoryAssets.length,
        icon: Boxes,
        tone: "text-emerald-200",
      },
      {
        label: t.digitalCustodyLabel,
        value: custodyAssets.length,
        icon: ShieldCheck,
        tone: "text-blue-200",
      },
      {
        label: t.searchResults,
        value: filteredAssets.length,
        icon: Activity,
        tone: "text-pink-200",
      },
    ],
    [
      custodyAssets.length,
      filteredAssets.length,
      inventoryAssets.length,
      normalizedAssets.length,
      t,
    ]
  );

  const openAddAssetModal = () => {
    setEditingAssetId(null);
    setFormData(initialForm);
    setValuationEstimate(null);
    setShowAddModal(true);
  };

  const openEditAssetModal = (asset: NormalizedAsset) => {
    setEditingAssetId(asset.id);
    setValuationEstimate(null);
    setFormData({
      asset_name: asset.displayName === "-" ? "" : asset.displayName,
      asset_tag: asset.displayTag,
      serial_number: asset.displaySerial === "-" ? "" : asset.displaySerial,
      category: resolveAssetCategoryKey(asset.category ?? asset.type ?? ""),
      manufacturer: asset.manufacturer ?? "",
      model: asset.model ?? "",
      technical_specs: asset.displaySpecs,
      warranty_end: asset.displayWarranty ?? "",
      purchase_cost:
        asset.displayPurchaseCost !== null ? String(asset.displayPurchaseCost) : "",
      warehouse_location: asset.displayLocation,
    });
    setShowAddModal(true);
  };

  const closeAssetModal = () => {
    setShowAddModal(false);
    setEditingAssetId(null);
    setFormData(initialForm);
    setValuationEstimate(null);
  };

  const handleDeleteAsset = async (asset: NormalizedAsset) => {
    const password = window.prompt(
      isArabic
        ? `للمسح النهائي للأصل "${asset.displayName}" أدخل كلمة السر`
        : `Enter password to permanently delete "${asset.displayName}"`
    );

    if (!(await verifyAdminGate(password))) {
      showToast("error", isArabic ? "كلمة السر غير صحيحة. لا يمكن مسح العنصر." : "Invalid password. Item was not deleted.");
      return;
    }

    const confirmed = window.confirm(
      isArabic
        ? `تأكيد مسح "${asset.displayName}" نهائياً؟`
        : `Confirm permanent deletion of "${asset.displayName}"?`
    );
    if (!confirmed) return;

    const { error } = await apiAssetDelete(asset.id);

    if (error) {
      showToast("error", isArabic ? "تعذر مسح الأصل من قاعدة البيانات." : "Unable to delete asset.");
      return;
    }

    showToast("success", isArabic ? "تم مسح الأصل بنجاح." : "Asset deleted successfully.");
    void logAdminActivity({
      action_type: "delete",
      entity_type: "asset",
      entity_label: asset.displayName,
      summary_ar: `حذف أصل: ${asset.displayName} (${asset.displayTag || asset.displaySerial})`,
      summary_en: `Deleted asset: ${asset.displayName} (${asset.displayTag || asset.displaySerial})`,
    });
    void fetchAssets(false);
  };

  const handleAddAsset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!formData.asset_name.trim() || !formData.asset_tag.trim()) {
      showToast(
        "error",
        "يرجى إدخال اسم الأصل وكود الأصل الداخلي."
      );
      return;
    }

    setIsSubmitting(true);

    const purchaseCost = formData.purchase_cost
      ? Number(formData.purchase_cost)
      : null;

    const assetPayload = {
      name: formData.asset_name.trim(),
      asset_tag: formData.asset_tag.trim(),
      serial_number: formData.serial_number.trim() || null,
      category: getCategoryKeyForSave(formData.category.trim()) || "معدات تقنية",
      manufacturer: formData.manufacturer.trim() || null,
      model: formData.model.trim() || null,
      specs: formData.technical_specs.trim() || null,
      warranty_expiry: formData.warranty_end || null,
      purchase_cost: Number.isFinite(purchaseCost) ? purchaseCost : null,
      warehouse_location: formData.warehouse_location.trim() || null,
      status: "available",
    };

    const { error } = editingAssetId
      ? await apiAssetUpdate(editingAssetId, assetPayload)
      : await apiAssetCreate(assetPayload);

    setIsSubmitting(false);

    if (error) {
      showToast("error", isArabic ? "تعذر حفظ الأصل. تأكد من أعمدة جدول assets في Supabase." : "Unable to save the asset. Check the assets table columns in Supabase.");
      return;
    }

    const wasEditing = Boolean(editingAssetId);
    setFormData(initialForm);
    setValuationEstimate(null);
    setShowAddModal(false);
    setEditingAssetId(null);
    showToast("success", "تمت إضافة الأصل إلى المخزن بنجاح.");
    void logAdminActivity({
      action_type: wasEditing ? "update" : "create",
      entity_type: "asset",
      entity_label: assetPayload.name,
      summary_ar: wasEditing
        ? `تعديل أصل: ${assetPayload.name} (${assetPayload.asset_tag})`
        : `إضافة أصل للمخزن: ${assetPayload.name} (${assetPayload.asset_tag})`,
      summary_en: wasEditing
        ? `Updated asset: ${assetPayload.name} (${assetPayload.asset_tag})`
        : `Added warehouse asset: ${assetPayload.name} (${assetPayload.asset_tag})`,
      metadata: {
        asset_tag: assetPayload.asset_tag,
        category: assetPayload.category,
        manufacturer: assetPayload.manufacturer,
        model: assetPayload.model,
      },
    });
    void fetchAssets(false);
  };

  const handleAssignCustody = async () => {
    if (!selectedEmployeeId || !selectedAvailableAssetId) {
      showToast("error", isArabic ? "يرجى اختيار الموظف والأصل المتاح قبل تأكيد التسليم." : "Please select an employee and an available asset before confirming handover.");
      return;
    }

    setIsAssigningCustody(true);

    const selectedAssetId = Number(selectedAvailableAssetId);
    const toEmployeeId = Number(selectedEmployeeId);
    const currentAsset = assets.find((item) => item.id === selectedAssetId);
    const fromEmployeeId = Number(
      currentAsset?.employee_id ?? currentAsset?.assigned_to ?? 0,
    ) || null;
    const custodyPayload = {
      employee_id: toEmployeeId,
      status: "عهدة",
      assigned_at: new Date().toISOString(),
    };

    const { error } = await apiAssetUpdate(selectedAssetId, custodyPayload);

    setIsAssigningCustody(false);

    if (error) {
      showToast("error", isArabic ? "تعذر تسليم العهدة. تأكد من أعمدة employee_id و assigned_at داخل جدول assets." : "Unable to assign custody. Check employee_id and assigned_at columns in the assets table.");
      return;
    }

    const toEmployeeName = resolveEmployeeLabel(toEmployeeId);
    const fromEmployeeName = resolveEmployeeLabel(fromEmployeeId);

    if (fromEmployeeId && fromEmployeeId !== toEmployeeId) {
      void logAssetLifecycleEvent({
        assetId: selectedAssetId,
        eventType: "transferred",
        employeeId: toEmployeeId,
        employeeName: toEmployeeName,
        fromEmployeeId,
        fromEmployeeName,
      });
    } else {
      void logAssetLifecycleEvent({
        assetId: selectedAssetId,
        eventType: "assigned",
        employeeId: toEmployeeId,
        employeeName: toEmployeeName,
      });
    }

    setSelectedEmployeeId("");
    setSelectedAvailableAssetId("");
    setShowAssignModal(false);
    setActiveTab("custody");
    showToast("success", "تم تسليم العهدة للموظف بنجاح.");
    void logAdminActivity({
      action_type: "assign",
      entity_type: "custody",
      entity_label: String(selectedAssetId),
      summary_ar: `تسليم عهدة للأصل #${selectedAssetId} إلى موظف #${selectedEmployeeId}`,
      summary_en: `Assigned custody for asset #${selectedAssetId} to employee #${selectedEmployeeId}`,
      metadata: {
        asset_id: selectedAssetId,
        employee_id: Number(selectedEmployeeId),
      },
    });
    void fetchAssets(false);
  };

  const handleReturnToInventory = async (assetId: number) => {
    const currentAsset = assets.find((item) => item.id === assetId);
    const fromEmployeeId = Number(
      currentAsset?.employee_id ?? currentAsset?.assigned_to ?? 0,
    ) || null;
    const fromEmployeeName = resolveEmployeeLabel(fromEmployeeId);

    const { error } = await apiAssetUpdate(assetId, {
      employee_id: null,
      status: "في المخزن",
      assigned_at: null,
    });

    if (error) {
      showToast("error", isArabic ? "تعذر إرجاع الأصل للمخزن." : "Unable to return asset to warehouse.");
      return;
    }

    void logAssetLifecycleEvent({
      assetId,
      eventType: "returned",
      employeeId: fromEmployeeId,
      employeeName: fromEmployeeName,
      fromEmployeeId,
      fromEmployeeName,
    });

    showToast("success", isArabic ? "تم إرجاع الأصل إلى المخزن." : "Asset returned to warehouse.");
    void logAdminActivity({
      action_type: "return",
      entity_type: "custody",
      entity_label: String(assetId),
      summary_ar: `إرجاع أصل #${assetId} إلى المخزن`,
      summary_en: `Returned asset #${assetId} to warehouse`,
    });
    void fetchAssets(false);
  };

  return (
    <div className={`space-y-6 ${tableTextClass}`} dir={pageDir}>
      <style jsx global>{`
        @media print {
          aside,
          nav,
          header,
          .no-print {
            display: none !important;
          }

          body,
          main,
          section,
          .disbursement-print-sheet {
            background: #ffffff !important;
            color: #000000 !important;
            box-shadow: none !important;
            text-shadow: none !important;
            backdrop-filter: none !important;
          }

          .disbursement-print-sheet {
            position: static !important;
            width: 100% !important;
            max-width: none !important;
          }
        }
      `}</style>
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6">
        <LedIntegrityGrid />
        <div className="relative z-10 flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/35 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
              <PackageCheck className="h-3.5 w-3.5" />
              Live LED Asset Integrity
            </div>
            <h1 className="neon-title text-2xl font-bold tracking-tight text-slate-50 sm:text-4xl">
              {t.assetsPageTitle}
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-200/85">
              {t.assetsPageDescription}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:w-auto xl:grid-cols-5 xl:gap-2">
            {stats.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-2xl border border-white/10 bg-slate-950/45 p-3 backdrop-blur-xl"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-300">{item.label}</span>
                    <Icon className={`h-4 w-4 ${item.tone}`} />
                  </div>
                  <p className={`mt-2 text-2xl font-bold ${item.tone}`}>
                    {item.value}
                  </p>
                </div>
              );
            })}
            <label className="relative flex items-center rounded-2xl border border-cyan-300/35 bg-cyan-500/10 p-3 backdrop-blur-xl">
              <Search
                className={`pointer-events-none absolute ${edgeStartClass} h-4 w-4 text-cyan-200`}
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className={`cyber-input w-full bg-transparent py-2 ${inputSearchPadding} text-sm text-cyan-100 placeholder-cyan-400/50 focus:outline-none`}
                placeholder={isArabic ? "بحث..." : "Search..."}
              />
            </label>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-[0_18px_42px_rgba(15,23,42,0.07)] sm:p-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-slate-50/90 p-1.5">
            {[
              {
                key: "inventory" as const,
                label: t.inventory,
                icon: PackageOpen,
                count: inventoryAssets.length,
              },
              {
                key: "custody" as const,
                label: t.digitalCustodyLabel,
                icon: ShieldCheck,
                count: custodyAssets.length,
              },
              {
                key: "temporary" as const,
                label: t.temporaryCustody,
                icon: Clock,
                count: temporaryCustodies.length,
              },
              {
                key: "disbursement" as const,
                label: isArabic ? "طلب صرف" : "Disbursement",
                icon: ReceiptText,
                count: disbursementRequests.length,
              },
            ].map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;

              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex min-w-[9.5rem] flex-1 items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition sm:flex-none ${
                    isActive
                      ? "border border-sky-200 bg-white text-sky-950 shadow-sm"
                      : "border border-transparent text-slate-600 hover:bg-white/80 hover:text-slate-900"
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Icon className={`h-4 w-4 ${isActive ? "text-sky-700" : "text-slate-500"}`} />
                    {tab.label}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                      isActive
                        ? "bg-sky-100 text-sky-800"
                        : "bg-slate-200/80 text-slate-700"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            {(activeTab === "inventory" || activeTab === "custody") && (
              <button
                type="button"
                onClick={openAddAssetModal}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-sky-700"
              >
                <Plus className="h-4 w-4" />
                {t.addAsset}
              </button>
            )}

            <button
              type="button"
              onClick={exportPDFReport}
              disabled={isExportingPDF || normalizedAssets.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExportingPDF ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="h-4 w-4" />
              )}
              {isArabic ? "تصدير PDF" : "Export PDF"}
            </button>

            {(activeTab === "inventory" || activeTab === "custody") && (
              <button
                type="button"
                onClick={() => setShowAssignModal(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2.5 text-sm font-bold text-violet-900 shadow-sm transition hover:border-violet-300 hover:bg-violet-100"
              >
                <UserPlus className="h-4 w-4" />
                {t.assignCustody}
              </button>
            )}

            {activeTab === "disbursement" && (
              <button
                type="button"
                onClick={() => setIsDisbursementModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-900 shadow-sm transition hover:border-indigo-300 hover:bg-indigo-100"
              >
                <ReceiptText className="h-4 w-4" />
                {isArabic ? "طلب صرف جديد" : "New Disbursement"}
              </button>
            )}
          </div>
        </div>
      </section>

      <AnimatePresence mode="wait">
        {isLoading ? (
          <motion.div
            key="loading"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="glass-panel flex h-64 items-center justify-center rounded-3xl"
          >
            <Loader2 className="h-8 w-8 animate-spin text-cyan-300" />
          </motion.div>
        ) : errorMessage ? (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="glass-panel rounded-3xl border-red-300/25 p-8 text-center text-red-100"
          >
            <XCircle className="mx-auto mb-3 h-8 w-8 text-red-300" />
            {errorMessage}
          </motion.div>
        ) : activeTab === "temporary" ? (
          <motion.div
            key="temporary"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="glass-panel overflow-hidden rounded-3xl border border-white/10 bg-slate-950/35 backdrop-blur-xl"
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/10 p-6">
              <h3 className="neon-title text-lg font-semibold text-slate-50">
                {t.temporaryCustody}
              </h3>
              <button
                onClick={() => setShowTempCustodyModal(true)}
                className="rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.2)] transition hover:bg-emerald-500/25"
              >
                <span className="inline-flex items-center gap-2">
                  <Plus className="h-4 w-4" />
                  {t.registerTemporaryCustody}
                </span>
              </button>
            </div>

            {temporaryCustodies.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-300">
                {language === "ar"
                  ? "لا توجد عهد مؤقتة مسجلة حالياً"
                  : "No temporary custodies registered yet"}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[900px] border-collapse ${tableTextClass} text-sm`}>
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.03] text-xs text-slate-300">
                      <th className="px-6 py-4 font-medium">
                        {language === "ar" ? "الموظف" : "Employee"}
                      </th>
                      <th className="px-6 py-4 font-medium">{t.assetName}</th>
                      <th className="px-6 py-4 font-medium">
                        {language === "ar" ? "البداية" : "Start"}
                      </th>
                      <th className="px-6 py-4 font-medium">
                        {language === "ar" ? "النهاية" : "End"}
                      </th>
                      <th className="px-6 py-4 font-medium">
                        {t.durationHours}
                      </th>
                      <th className="px-6 py-4 font-medium">{t.action}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {temporaryCustodies.map((custody) => {
                      const emp = Array.isArray(custody.employees)
                        ? custody.employees[0]
                        : custody.employees;
                      const ast = Array.isArray(custody.assets)
                        ? custody.assets[0]
                        : custody.assets;
                      const isActive =
                        custody.status === "نشط" ||
                        custody.status === "Ù†Ø´Ø·" ||
                        custody.status?.toLowerCase() === "active";

                      return (
                        <tr
                          key={custody.id}
                          className="border-b border-white/5 text-xs transition hover:bg-cyan-400/[0.04]"
                        >
                          <td className="px-6 py-4 font-medium">
                            {emp ? (
                              <Link
                                href={`/dashboard/employees/${custody.employee_id}`}
                                className="text-white hover:text-cyan-400 transition-colors duration-200 font-medium hover:underline cursor-pointer"
                              >
                                {emp.full_name}
                              </Link>
                            ) : (
                              <span className="text-slate-100">-</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-slate-200">
                            {ast?.name || "-"}
                          </td>
                          <td className="px-6 py-4 text-slate-300">
                            {custody.start_date} {custody.start_time}
                          </td>
                          <td className="px-6 py-4 text-slate-300">
                            {custody.end_date} {custody.end_time}
                          </td>
                          <td className="px-6 py-4 font-semibold text-emerald-100">
                            {custody.duration_hours || 0}
                          </td>
                          <td className="px-6 py-4">
                            {isActive ? (
                              <div className="flex items-center gap-2 flex-wrap">
                                <button
                                  onClick={() => printTempCustody(custody)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300/30 bg-amber-500/10 px-3 py-1.5 text-amber-100 transition hover:border-amber-300/60 hover:bg-amber-500/20"
                                >
                                  <Printer className="h-3.5 w-3.5" />
                                  {t.print}
                                </button>
                                <button
                                  onClick={() =>
                                    handleReturnTemporaryCustody(
                                      custody.id,
                                      custody.asset_id
                                    )
                                  }
                                  disabled={isReturning === custody.id}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1.5 text-rose-100 transition hover:border-rose-300/60 hover:bg-rose-500/20 disabled:opacity-60 disabled:cursor-not-allowed shadow-[0_0_16px_rgba(244,63,94,0.1)] hover:shadow-[0_0_20px_rgba(244,63,94,0.2)]"
                                >
                                  {isReturning === custody.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  )}
                                  تأكيد الاسترداد
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTemporaryCustody(custody)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300/30 bg-red-500/10 px-3 py-1.5 text-red-100 transition hover:border-red-300/60 hover:bg-red-500/20"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {isArabic ? "مسح" : "Delete"}
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-col gap-2">
                                <div className="flex items-center gap-2 rounded-lg border border-emerald-300/40 bg-emerald-500/15 px-3 py-1.5 w-fit">
                                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                  <span className="text-xs font-semibold text-emerald-100">
                                    تم التسليم 🟢
                                  </span>
                                </div>
                                <span className="text-xs text-slate-400 block mt-1">
                                  تم الإرجاع:{" "}
                                  {new Date(
                                    custody.returned_at!
                                  ).toLocaleDateString("ar-EG")}{" "}
                                  {new Date(custody.returned_at!).toLocaleTimeString(
                                    "ar-EG",
                                    { hour: "2-digit", minute: "2-digit" }
                                  )}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteTemporaryCustody(custody)}
                                  className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-red-300/30 bg-red-500/10 px-3 py-1.5 text-red-100 transition hover:border-red-300/60 hover:bg-red-500/20"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {isArabic ? "مسح" : "Delete"}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        ) : activeTab === "disbursement" ? (
          <motion.div
            key="disbursement"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="glass-panel overflow-hidden rounded-3xl border border-white/10 bg-slate-950/35 backdrop-blur-xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 p-6">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.22em] text-indigo-300/80">
                  Disbursement Log
                </p>
                <h3 className="neon-title mt-1 text-lg font-semibold text-slate-50">
                  سجل طلبات الصرف
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsDisbursementModalOpen(true)}
                className="rounded-xl border border-indigo-300/45 bg-indigo-500/15 px-4 py-2 text-sm text-indigo-100 shadow-[0_0_20px_rgba(129,140,248,0.2)] transition hover:bg-indigo-500/25"
              >
                <span className="inline-flex items-center gap-2">
                  <Plus className="h-4 w-4" />
                  طلب صرف جديد
                </span>
              </button>
            </div>

            {disbursementRequests.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-300">
                لا توجد طلبات صرف مسجلة حالياً
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[950px] border-collapse ${tableTextClass} text-sm`}>
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.03] text-xs text-slate-300">
                      <th className="px-6 py-4 font-medium">التاريخ</th>
                      <th className="px-6 py-4 font-medium">نوع الصرف</th>
                      <th className="px-6 py-4 font-medium">مقدم الطلب</th>
                      <th className="px-6 py-4 font-medium">المبلغ</th>
                      <th className="px-6 py-4 font-medium">الحالة</th>
                      <th className="px-6 py-4 font-medium">{t.action}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {disbursementRequests.map((request) => {
                      const status = request.status ?? "Pending";
                      const isApproved = status === "Approved";
                      const isRejected = status === "Rejected";
                      const statusClass = isApproved
                        ? "border-emerald-300/35 bg-emerald-500/10 text-emerald-100"
                        : isRejected
                          ? "border-rose-300/35 bg-rose-500/10 text-rose-100"
                          : "border-amber-300/35 bg-amber-500/10 text-amber-100";

                      return (
                        <tr
                          key={request.id}
                          onMouseEnter={() => setHoveredDisbursement(request)}
                          onMouseLeave={() => setHoveredDisbursement(null)}
                          className="border-b border-white/5 text-xs transition hover:bg-indigo-400/[0.06]"
                        >
                          <td className="px-6 py-4 text-slate-300">
                            {new Date(request.created_at).toLocaleString("ar-EG")}
                          </td>
                          <td className="px-6 py-4 font-semibold text-indigo-100">
                            {request.disbursement_type}
                          </td>
                          <td className="px-6 py-4 text-slate-100">
                            <div className="font-semibold">{request.applicant_name}</div>
                            <div className="mt-1 text-[11px] text-slate-400">{request.job_title}</div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="font-mono font-black text-emerald-100">
                              {Number(request.amount_number).toLocaleString("ar-EG")} ج.م
                            </div>
                            <div className="mt-1 max-w-[260px] truncate text-[11px] text-slate-400">
                              {request.amount_words}
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`rounded-full border px-3 py-1 text-[11px] font-semibold ${statusClass}`}>
                              {status}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap items-center gap-2">
                              {isAdminUser && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => updateDisbursementStatus(request.id, "Approved")}
                                    disabled={isApproved}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300/30 bg-emerald-500/10 px-3 py-1.5 text-emerald-100 transition hover:border-emerald-300/60 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    موافقة
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => updateDisbursementStatus(request.id, "Rejected")}
                                    disabled={isRejected}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1.5 text-rose-100 transition hover:border-rose-300/60 hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                    رفض
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => printDisbursementRequest(request)}
                                disabled={!isApproved}
                                title={isApproved ? "طباعة الطلب" : "لا يمكن الطباعة إلا بعد الموافقة"}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300/30 bg-indigo-500/10 px-3 py-1.5 text-indigo-100 transition hover:border-indigo-300/60 hover:bg-indigo-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                              >
                                <Printer className="h-3.5 w-3.5" />
                                طباعة الطلب
                              </button>
                              {isAdminUser && (
                                <button
                                  type="button"
                                  onClick={() => void deleteDisbursementRequest(request)}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300/30 bg-red-500/10 px-3 py-1.5 text-red-100 transition hover:border-red-300/60 hover:bg-red-500/20"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  مسح
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden rounded-3xl border border-slate-200 bg-white/95 shadow-[0_18px_42px_rgba(15,23,42,0.07)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-5 py-4 sm:px-6">
              <div>
                <p className="font-mono text-[11px] font-black uppercase tracking-[0.18em] text-sky-800">
                  {activeTab === "inventory"
                    ? t.inventory
                    : t.digitalCustodyLabel}
                </p>
                <h3 className="mt-1 text-lg font-black text-slate-950">
                  {activeTab === "inventory"
                    ? isArabic
                      ? "أصول المخزن المتاحة"
                      : "Available Warehouse Assets"
                    : isArabic
                      ? "العهد الرقمية المسلّمة"
                      : "Assigned Digital Custody"}
                </h3>
              </div>
              <span className="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-bold text-sky-900">
                {filteredAssets.length}{" "}
                {isArabic ? "نتيجة" : "results"}
              </span>
            </div>

            {filteredAssets.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-sky-700">
                  <PackageOpen className="h-7 w-7" />
                </span>
                <p className="text-base font-bold text-slate-900">
                  {t.noResultsInInventory}{" "}
                  {activeTab === "inventory" ? t.inventory : t.digitalCustodyLabel}
                </p>
                <p className="mt-2 max-w-md text-sm font-medium text-slate-600">
                  {activeTab === "inventory"
                    ? isArabic
                      ? "لا توجد أصول في المخزن حالياً. يمكنك إضافة أصل جديد من الزر أعلاه."
                      : "No warehouse assets yet. Use Add Asset above to register a new item."
                    : isArabic
                      ? "لا توجد عهد مسلّمة حالياً."
                      : "No assigned custody records at the moment."}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className={`w-full min-w-[860px] border-collapse ${tableTextClass}`}>
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-100/90 text-xs font-bold uppercase tracking-wide text-slate-600">
                      <th className="px-6 py-4 font-bold">{t.assetName}</th>
                      <th className="px-6 py-4 font-bold">{t.serialNumber}</th>
                      <th className="px-6 py-4 font-bold">
                        {activeTab === "inventory" ? t.category : t.assignedEmployee}
                      </th>
                      <th className="px-6 py-4 font-bold">{t.action}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAssets.map((asset, index) => (
                      <motion.tr
                        key={`${asset.id}-${asset.displayTag}`}
                        layout
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.018, 0.18) }}
                        className="group border-b border-slate-100 text-sm text-slate-800 transition hover:bg-sky-50/60"
                      >
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            onClick={() => openAssetDetails(asset)}
                            className={`inline-flex max-w-[360px] items-center gap-3 ${tableTextClass} font-semibold text-slate-900 transition-colors duration-200 hover:text-sky-700`}
                          >
                            <span className="rounded-xl border border-sky-200 bg-sky-50 p-2 text-sky-700 transition group-hover:border-sky-300">
                              <AssetIcon category={asset.displayCategory} />
                            </span>
                            <span className="truncate">{asset.displayName}</span>
                          </button>
                        </td>
                        <td className="px-6 py-4 font-mono text-xs text-slate-600">
                          {asset.displaySerial}
                        </td>
                        {activeTab === "inventory" ? (
                          <>
                            <td className="px-6 py-4">
                              <span className="inline-flex rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                                {asset.displayCategory}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditAssetModal(asset)}
                                  className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-900 transition hover:bg-sky-100"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    <Pencil className="h-3.5 w-3.5" />
                                    {isArabic ? "تعديل" : "Edit"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteAsset(asset)}
                                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    <Trash2 className="h-3.5 w-3.5" />
                                    {isArabic ? "مسح" : "Delete"}
                                  </span>
                                </button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-6 py-4">
                              <Link
                                href={`/dashboard/employees/${
                                  asset.employee_id ?? asset.assigned_to ?? ""
                                }`}
                                className="inline-flex flex-col rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sky-900 transition hover:border-sky-300 hover:bg-sky-100"
                              >
                                <span className="font-semibold">{asset.employeeName}</span>
                                <span className="mt-0.5 text-[11px] text-slate-600">
                                  {asset.employeeTitle}
                                </span>
                              </Link>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleReturnToInventory(asset.id)}
                                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100"
                                >
                                  {t.returnToWarehouse}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteAsset(asset)}
                                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 transition hover:bg-rose-100"
                                >
                                  <span className="inline-flex items-center gap-1.5">
                                    <Trash2 className="h-3.5 w-3.5" />
                                    {isArabic ? "مسح" : "Delete"}
                                  </span>
                                </button>
                              </div>
                            </td>
                          </>
                        )}
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {selectedAssetDetails && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl"
            onClick={() => setSelectedAssetDetails(null)}
          >
            <motion.div
              initial={{ y: 24, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 14, opacity: 0, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onClick={(event) => event.stopPropagation()}
              className={`relative max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl border border-white/10 bg-slate-950/70 p-6 ${tableTextClass} shadow-[0_0_60px_rgba(34,211,238,0.18)] backdrop-blur-xl`}
              dir={pageDir}
            >
              <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-l from-transparent via-cyan-300/80 to-transparent" />
              <div className="pointer-events-none absolute -left-20 -top-20 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-24 right-0 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />

              <button
                type="button"
                onClick={() => setSelectedAssetDetails(null)}
                className={`absolute top-5 ${isArabic ? "left-5" : "right-5"} rounded-xl border border-white/15 bg-slate-900/60 p-2 text-slate-200 transition hover:border-cyan-300/45 hover:text-cyan-100`}
                aria-label={isArabic ? "إغلاق" : "Close"}
              >
                <X className="h-4 w-4" />
              </button>

              <div className="relative mb-6 flex flex-col gap-5 pl-12 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 items-start gap-4">
                  <div className="rounded-2xl border border-cyan-300/35 bg-cyan-500/15 p-4 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.22)]">
                    <AssetIcon
                      category={selectedAssetDetails.displayCategory}
                    />
                  </div>
                  <div className="min-w-0">
                    <span
                      className={`mb-3 inline-flex rounded-full border px-3 py-1 text-xs ${
                        statusStyles[selectedAssetDetails.displayStatus] ??
                        statusStyles.available
                      }`}
                    >
                      {assetStatusLabel(selectedAssetDetails.displayStatus)}
                    </span>
                    <h3 className="neon-title text-2xl font-bold text-slate-50">
                      {selectedAssetDetails.displayName}
                    </h3>
                    <p className="mt-2 text-sm text-slate-300">
                      {selectedAssetDetails.displayCategory}
                    </p>
                  </div>
                </div>

                <span className="inline-flex items-center gap-1 self-start rounded-full border border-emerald-300/25 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  LED Sync
                </span>
              </div>

              <div className="relative grid gap-3 md:grid-cols-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="text-xs text-slate-400">{isArabic ? "كود الأصل الداخلي" : "Internal Asset Tag"}</p>
                  <p className="mt-2 font-semibold text-cyan-100">
                    {selectedAssetDetails.displayTag}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="text-xs text-slate-400">{isArabic ? "الرقم التسلسلي" : "Serial Number"}</p>
                  <p className="mt-2 font-mono text-sm font-semibold text-slate-100">
                    {selectedAssetDetails.displaySerial}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <Factory className="h-3.5 w-3.5 text-cyan-300" />
                    {isArabic ? "الشركة والموديل" : "Manufacturer & Model"}
                  </p>
                  <p className="mt-2 font-semibold text-slate-100">
                    {selectedAssetDetails.displayManufacturerModel || "-"}
                  </p>
                </div>
              </div>

              <div className="relative mt-3 grid gap-3 md:grid-cols-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <MapPin className="h-3.5 w-3.5 text-cyan-300" />
                    {isArabic ? "موقع الحفظ بالرف/المخزن" : "Warehouse / Rack Location"}
                  </p>
                  <p className="mt-2 font-semibold text-slate-100">
                    {selectedAssetDetails.displayLocation}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <CalendarClock className="h-3.5 w-3.5 text-cyan-300" />
                    {isArabic ? "تاريخ انتهاء الضمان" : "Warranty Expiry"}
                  </p>
                  <p className="mt-2 font-semibold text-slate-100">
                    {formatDate(selectedAssetDetails.displayWarranty)}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="inline-flex items-center gap-1 text-xs text-slate-400">
                    <DollarSign className="h-3.5 w-3.5 text-cyan-300" />
                    {isArabic ? "تكلفة الشراء" : "Purchase Cost"}
                  </p>
                  <p className="mt-2 font-semibold text-emerald-100">
                    {formatMoney(selectedAssetDetails.displayPurchaseCost)}
                  </p>
                </div>
              </div>

              <div className="relative mt-3 rounded-2xl border border-white/10 bg-slate-950/45 p-5">
                <p className="mb-3 inline-flex items-center gap-2 text-xs text-slate-400">
                  <FileText className="h-4 w-4 text-cyan-300" />
                  {isArabic ? "المواصفات الفنية" : "Technical Specs"}
                </p>
                <p className="whitespace-pre-line text-sm leading-7 text-slate-100/90">
                  {selectedAssetDetails.displaySpecs}
                </p>
              </div>

              <div className="relative mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="rounded-xl border border-blue-300/30 bg-blue-500/15 p-3 text-blue-100">
                      <UserRound className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-100">
                        {selectedAssetDetails.isAssigned
                          ? selectedAssetDetails.employeeName
                          : isArabic ? "غير مسند" : "Unassigned"}
                      </p>
                      <p className="mt-1 text-xs text-slate-400">
                        {selectedAssetDetails.isAssigned
                          ? selectedAssetDetails.employeeTitle
                          : isArabic ? "بدون مسمى وظيفي" : "No Job Title"}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full border border-white/10 bg-slate-950/45 px-3 py-1 text-xs text-slate-300">
                    {selectedAssetDetails.isAssigned
                      ? selectedAssetDetails.departmentName
                      : isArabic ? "ملكية المخزن" : "Warehouse Ownership"}
                  </span>
                </div>
              </div>

              <div className="relative mt-4 rounded-2xl border border-cyan-300/20 bg-slate-950/45 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <p className="inline-flex items-center gap-2 text-sm font-semibold text-cyan-100">
                    <Activity className="h-4 w-4" />
                    {isArabic ? "حياة الأصل (سجل التنقلات)" : "Asset Lifecycle History"}
                  </p>
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] text-slate-300">
                    {assetLifecycleEvents.length}{" "}
                    {isArabic ? "حدث" : "events"}
                  </span>
                </div>

                {isLoadingAssetLifecycle ? (
                  <div className="flex items-center gap-2 text-sm text-slate-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isArabic ? "جاري تحميل السجل..." : "Loading history..."}
                  </div>
                ) : assetLifecycleEvents.length === 0 ? (
                  <p className="text-sm leading-6 text-slate-400">
                    {isArabic
                      ? "لا يوجد سجل تنقلات بعد. أي تسليم أو إرجاع أو نقل من الآن هيتسجل هنا بالتاريخ والوقت."
                      : "No movement history yet. Future assign, return, and transfer actions will appear here with date and time."}
                  </p>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto pe-1">
                    {assetLifecycleEvents.map((event) => {
                      const tone =
                        event.event_type === "returned"
                          ? "border-amber-300/25 bg-amber-500/10 text-amber-100"
                          : event.event_type === "transferred"
                            ? "border-violet-300/25 bg-violet-500/10 text-violet-100"
                            : "border-emerald-300/25 bg-emerald-500/10 text-emerald-100";
                      return (
                        <div
                          key={event.id}
                          className={`rounded-xl border px-3 py-2.5 ${tone}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm font-semibold">
                              {assetLifecycleEventLabel(event, isArabic)}
                            </p>
                            <p className="inline-flex items-center gap-1 text-xs opacity-90">
                              <Clock className="h-3.5 w-3.5" />
                              {formatAssetLifecycleDateTime(
                                event.created_at,
                                isArabic ? "ar-EG" : "en-GB",
                              )}
                            </p>
                          </div>
                          {event.note ? (
                            <p className="mt-1 text-xs opacity-80">{event.note}</p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="relative mt-5 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500">
                  {isArabic ? "آخر تحديث:" : "Last Updated:"}{" "}
                  {formatDate(
                    selectedAssetDetails.updated_at ??
                      selectedAssetDetails.purchase_date
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedAssetDetails(null)}
                  className="rounded-2xl border border-cyan-300/35 bg-cyan-500/15 px-5 py-2.5 text-sm text-cyan-50 shadow-[0_0_22px_rgba(34,211,238,0.16)] transition hover:-translate-y-0.5 hover:bg-cyan-500/25"
                >
                  {isArabic ? "إغلاق" : "Close"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {hoveredDisbursement && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            className="pointer-events-none fixed bottom-6 left-6 z-[70] w-[420px] max-w-[calc(100vw-3rem)] rounded-3xl border border-indigo-300/25 bg-slate-950/95 p-5 text-right shadow-[0_0_55px_rgba(129,140,248,0.22)] backdrop-blur-2xl"
            dir="rtl"
          >
            <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-indigo-300">
              Disbursement Preview
            </p>
            <h3 className="mt-2 text-lg font-black text-white">
              طلب صرف - {hoveredDisbursement.disbursement_type}
            </h3>
            <div className="mt-4 grid gap-2 text-xs text-slate-200">
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <span className="text-slate-400">مقدم الطلب: </span>
                {hoveredDisbursement.applicant_name} - {hoveredDisbursement.job_title}
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                <span className="text-slate-400">المبلغ: </span>
                {Number(hoveredDisbursement.amount_number).toLocaleString("ar-EG")} ج.م
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3 leading-6">
                <span className="text-slate-400">البيان: </span>
                {hoveredDisbursement.description}
              </div>
              <div className="text-[11px] text-slate-500">
                {new Date(hoveredDisbursement.created_at).toLocaleString("ar-EG")}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {isDisbursementModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl print:bg-white print:p-0"
            onClick={() => setIsDisbursementModalOpen(false)}
          >
            <motion.div
              initial={{ y: 24, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 14, opacity: 0, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onClick={(event) => event.stopPropagation()}
              className="disbursement-print-sheet relative max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl border border-indigo-300/20 bg-slate-950/85 p-6 text-right text-slate-100 shadow-[0_0_70px_rgba(129,140,248,0.22)] backdrop-blur-2xl print:max-h-none print:rounded-none print:border-2 print:border-black print:bg-white print:text-black print:shadow-none"
              dir="rtl"
            >
              <div className="no-print pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-l from-transparent via-indigo-300/80 to-transparent" />
              <div className="no-print pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-indigo-400/10 blur-3xl" />

              <div className="relative mb-6 flex items-start justify-between gap-4 print:justify-center">
                <div className="text-center">
                  <p className="no-print mb-2 inline-flex items-center gap-2 rounded-full border border-indigo-300/30 bg-indigo-500/10 px-3 py-1 text-xs text-indigo-100">
                    <ReceiptText className="h-3.5 w-3.5" />
                    Disbursement Request
                  </p>
                  <h3 className="neon-title text-2xl font-black text-indigo-100 print:text-black print:[text-shadow:none]">
                    طلب صرف (نقداً/شيك/عهدة)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDisbursementModalOpen(false)}
                  className="no-print rounded-xl border border-white/15 bg-slate-900/60 p-2 text-slate-200 transition hover:border-indigo-300/45 hover:text-indigo-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2 print:grid-cols-2 print:gap-0">
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 print:rounded-none print:border-black print:bg-white">
                  <p className="text-xs text-slate-400 print:text-black">التاريخ والوقت</p>
                  <p className="mt-2 font-mono text-sm font-bold text-cyan-100 print:text-black">
                    {liveNow.toLocaleString("ar-EG")}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 print:rounded-none print:border-black print:bg-white">
                  <p className="text-xs text-slate-400 print:text-black">المدير المباشر / مدير الإدارة</p>
                  <p className="mt-2 text-sm font-bold text-white print:text-black">أحمد عشري</p>
                </div>

                <div className="rounded-2xl border border-red-300/35 bg-red-500/10 p-4 leading-7 text-red-50 md:col-span-2 print:rounded-none print:border-black print:bg-white print:text-black">
                  <p className="mb-1 font-black">قرار إداري هام</p>
                  يمنع منعاً باتاً شراء أي منتجات تابعة للجهات أو الشركات المرتبطة بالدول الداعمة للعدوان على غزة...
                </div>

                <label className="text-sm text-slate-200 print:text-black">
                  نوع الصرف
                  <select
                    value={disbursementForm.disbursement_type}
                    onChange={(event) =>
                      setDisbursementForm((current) => ({
                        ...current,
                        disbursement_type: event.target.value,
                      }))
                    }
                    className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                  >
                    <option value="نقداً">نقداً</option>
                    <option value="شيك">شيك</option>
                    <option value="عهدة">عهدة</option>
                  </select>
                </label>

                <label className="text-sm text-slate-200 print:text-black">
                  مقدم الطلب (الاسم)
                  <select
                    value={disbursementForm.applicant_name}
                    onChange={(event) =>
                      handleDisbursementApplicantChange(event.target.value)
                    }
                    className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                  >
                    {disbursementApplicants.map((applicant) => (
                      <option key={applicant.name} value={applicant.name}>
                        {applicant.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200 print:text-black">
                  الوظيفة
                  <input
                    value={disbursementForm.job_title}
                    readOnly
                    className={`${fieldClass} bg-slate-900/55 text-cyan-100 print:border print:border-black print:bg-white print:text-black`}
                  />
                </label>

                <label className="text-sm text-slate-200 print:text-black">
                  اسم الموظف المستفيد
                  <select
                    value={disbursementForm.beneficiary_employee_id}
                    onChange={(event) => handleBeneficiaryEmployeeSelect(event.target.value)}
                    className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                  >
                    <option value="">بدون موظف محدد / اختر موظف</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.full_name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200 print:text-black">
                  الإدارة المستفيدة
                  <select
                    value={disbursementForm.beneficiary_department_id}
                    onChange={(event) => handleBeneficiaryDepartmentSelect(event.target.value)}
                    className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                  >
                    <option value="">اختر الإدارة المستفيدة</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>
                        {department.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid gap-3 md:col-span-2 md:grid-cols-[170px_150px_1fr] print:grid-cols-3 print:gap-0">
                  <label className="text-sm text-slate-200 print:text-black">
                    المبلغ رقماً
                    <input
                      type="number"
                      value={disbursementForm.amount_number}
                      onChange={(event) => {
                        const nextAmount = event.target.value;
                        setDisbursementForm((current) => ({
                          ...current,
                          amount_number: nextAmount,
                          amount_words: numberToArabicWords(nextAmount, current.currency),
                        }));
                      }}
                      className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                      placeholder="0"
                    />
                  </label>
                  <label className="text-sm text-slate-200 print:text-black">
                    العملة
                    <select
                      value={disbursementForm.currency}
                      onChange={(event) => {
                        const nextCurrency = event.target.value;
                        setDisbursementForm((current) => ({
                          ...current,
                          currency: nextCurrency,
                          amount_words: numberToArabicWords(current.amount_number, nextCurrency),
                        }));
                      }}
                      className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                    >
                      <option value="EGP">EGP - جنيه مصري</option>
                      <option value="USD">USD - دولار</option>
                      <option value="SAR">SAR - ريال سعودي</option>
                      <option value="EUR">EUR - يورو</option>
                    </select>
                  </label>
                  <label className="text-sm text-slate-200 print:text-black">
                    المبلغ كتابة
                    <input
                      value={disbursementForm.amount_words}
                      onChange={(event) =>
                        setDisbursementForm((current) => ({
                          ...current,
                          amount_words: event.target.value,
                        }))
                      }
                      className={`${fieldClass} print:border print:border-black print:bg-white print:text-black`}
                      placeholder="# جنيه مصري فقط لا غير #"
                    />
                  </label>
                </div>

                <label className="text-sm text-slate-200 md:col-span-2 print:text-black">
                  البيان / تفاصيل الطلب
                  <textarea
                    value={disbursementForm.description}
                    onChange={(event) =>
                      setDisbursementForm((current) => ({
                        ...current,
                        description: event.target.value,
                      }))
                    }
                    className="cyber-input mt-1 min-h-32 w-full resize-none rounded-xl px-3 py-3 text-sm leading-7 print:border print:border-black print:bg-white print:text-black"
                    placeholder="اكتب تفاصيل الأصناف أو سبب طلب الصرف..."
                  />
                </label>
              </div>

              <div className="mt-6 hidden grid-cols-4 border border-black text-sm print:grid">
                {[
                  "مقدم الطلب\nالاسم / الوظيفة / التوقيع",
                  "المدير المباشر\nمدير الإدارة",
                  "السادة / الإدارة المالية\nلا مانع منحه مبلغ / يؤجل",
                  "الإدارة المالية\nالمراجع الداخلي / اعتماد نائب المدير التنفيذي",
                ].map((label) => (
                  <div key={label} className="min-h-32 whitespace-pre-line border border-black p-3 font-bold">
                    {label}
                  </div>
                ))}
              </div>

              <div className="no-print mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setIsDisbursementModalOpen(false)}
                  className="rounded-2xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm text-slate-200 transition hover:bg-white/10"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleSaveDisbursement}
                  disabled={isSavingDisbursement}
                  className="rounded-2xl border border-indigo-300/45 bg-indigo-500/20 px-5 py-2.5 text-sm font-semibold text-indigo-50 shadow-[0_0_24px_rgba(129,140,248,0.22)] transition hover:-translate-y-0.5 hover:bg-indigo-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    {isSavingDisbursement ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    حفظ وإرسال
                  </span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {beneficiaryDepartmentPicker && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xl"
            onClick={() => setBeneficiaryDepartmentPicker(null)}
          >
            <motion.div
              initial={{ y: 18, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0, scale: 0.98 }}
              onClick={(event) => event.stopPropagation()}
              className="w-full max-w-xl rounded-3xl border border-cyan-300/20 bg-slate-950/95 p-5 text-right text-slate-100 shadow-[0_0_60px_rgba(34,211,238,0.18)]"
              dir="rtl"
            >
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-cyan-300">
                    Beneficiary Department
                  </p>
                  <h3 className="mt-1 text-xl font-black text-white">
                    {beneficiaryDepartmentPicker.name}
                  </h3>
                  <p className="mt-1 text-xs text-slate-400">
                    اختر موظفاً من الإدارة أو اعتمد الطلب باسم الإدارة بالكامل.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBeneficiaryDepartmentPicker(null)}
                  className="rounded-xl border border-white/10 bg-white/5 p-2 text-slate-200 transition hover:bg-white/10"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {employeesInPickerDepartment.length === 0 ? (
                  <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-slate-300">
                    لا يوجد موظفين مسجلين داخل هذه الإدارة حالياً.
                  </div>
                ) : (
                  employeesInPickerDepartment.map((employee) => (
                    <button
                      key={employee.id}
                      type="button"
                      onClick={() => {
                        handleBeneficiaryEmployeeSelect(String(employee.id));
                        setBeneficiaryDepartmentPicker(null);
                      }}
                      className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3 text-right transition hover:border-cyan-300/35 hover:bg-cyan-500/10"
                    >
                      <span>
                        <span className="block font-bold text-white">{employee.full_name}</span>
                        <span className="mt-1 block text-xs text-slate-400">
                          {employee.job_title || "بدون وظيفة"}
                        </span>
                      </span>
                      <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                        اختيار
                      </span>
                    </button>
                  ))
                )}
              </div>

              <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setBeneficiaryDepartmentPicker(null)}
                  className="rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 transition hover:bg-white/10"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={confirmWholeBeneficiaryDepartment}
                  className="rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-4 py-2 text-sm font-bold text-emerald-100 transition hover:bg-emerald-500/25"
                >
                  اعتماد الإدارة بالكامل بدون موظف
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showTempCustodyModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl"
            onClick={() => setShowTempCustodyModal(false)}
          >
            <motion.div
              initial={{ y: 24, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 14, opacity: 0, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onClick={(event) => event.stopPropagation()}
              className={`relative w-full max-w-2xl rounded-3xl border border-white/10 bg-slate-950/75 p-6 ${tableTextClass} shadow-[0_0_60px_rgba(34,211,238,0.18)] backdrop-blur-xl`}
              dir={pageDir}
            >
              <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-l from-transparent via-emerald-300/80 to-transparent" />
              <div className="pointer-events-none absolute -left-20 -top-20 h-56 w-56 rounded-full bg-emerald-400/10 blur-3xl" />

              <div className="relative mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-emerald-300/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-100">
                    <Clock className="h-3.5 w-3.5" />
                    Temporary Custody Registration
                  </p>
                  <h3 className="neon-title text-xl font-semibold text-emerald-100">
                    {t.registerTemporaryCustody}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTempCustodyModal(false)}
                  className="rounded-xl border border-white/15 bg-slate-900/60 p-2 text-slate-200 transition hover:border-emerald-300/45 hover:text-emerald-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="relative grid gap-4 md:grid-cols-2">
                <label className="text-sm text-slate-200">
                  {language === "ar" ? "الموظف" : "Employee"}
                  <select
                    value={tempFormData.employee_id}
                    onChange={(e) =>
                      setTempFormData((p) => ({
                        ...p,
                        employee_id: e.target.value,
                      }))
                    }
                    className={`${fieldClass} border-emerald-300/20 focus:border-emerald-300/60 focus:shadow-[0_0_20px_rgba(16,185,129,0.18)]`}
                  >
                    <option value="">اختر الموظف</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200">
                  {t.custodySource}
                  <div className="mt-1 flex gap-3 rounded-xl border border-white/10 bg-white/5 p-2">
                    {(["warehouse", "employee"] as const).map((val) => (
                      <label
                        key={val}
                        className="flex items-center gap-2 cursor-pointer text-xs"
                      >
                        <input
                          type="radio"
                          name="source"
                          checked={tempFormData.source_type === val}
                          onChange={() =>
                            setTempFormData((p) => ({
                              ...p,
                              source_type: val,
                              asset_id: "",
                              source_employee_id: "",
                            }))
                          }
                          className="cursor-pointer"
                        />
                        <span className="text-slate-100">
                          {val === "warehouse"
                            ? t.fromWarehouse
                            : t.fromAnotherEmployee}
                        </span>
                      </label>
                    ))}
                  </div>
                </label>

                <label className="text-sm text-slate-200 md:col-span-2">
                  {t.assetName}
                  <select
                    value={tempFormData.asset_id}
                    onChange={(e) =>
                      setTempFormData((p) => ({
                        ...p,
                        asset_id: e.target.value,
                      }))
                    }
                    className={`${fieldClass} border-emerald-300/20 focus:border-emerald-300/60 focus:shadow-[0_0_20px_rgba(16,185,129,0.18)]`}
                  >
                    <option value="">اختر الأصل</option>
                    {filteredAssetsByCustodySource.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.displayTag} - {asset.displayName}
                      </option>
                    ))}
                  </select>
                </label>

                {tempFormData.source_type === "employee" && (
                  <label className="text-sm text-slate-200 md:col-span-2">
                    {language === "ar" ? "الموظف الحالي" : "Current Employee"}
                    <select
                      value={tempFormData.source_employee_id}
                      onChange={(e) =>
                        setTempFormData((p) => ({
                          ...p,
                          source_employee_id: e.target.value,
                        }))
                      }
                      className={`${fieldClass} border-emerald-300/20 focus:border-emerald-300/60 focus:shadow-[0_0_20px_rgba(16,185,129,0.18)]`}
                    >
                      <option value="">اختر الموظف الحالي</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <div className="text-sm text-slate-200 md:col-span-2">
                  <p className="mb-2 text-xs text-slate-400">
                    {language === "ar" ? "البداية" : "Start"}
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={startDateTime.date}
                      disabled
                      className={`${fieldClass} flex-1 border-emerald-300/20 cursor-not-allowed bg-emerald-500/5`}
                    />
                    <input
                      type="time"
                      value={startDateTime.time}
                      disabled
                      className={`${fieldClass} flex-1 border-emerald-300/20 cursor-not-allowed bg-emerald-500/5`}
                    />
                  </div>
                </div>

                <div className="text-sm text-slate-200 md:col-span-2">
                  <p className="mb-2 text-xs text-slate-400">
                    {language === "ar" ? "النهاية" : "End"}
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={tempFormData.end_date}
                      onChange={(e) =>
                        setTempFormData((p) => ({
                          ...p,
                          end_date: e.target.value,
                        }))
                      }
                      className={`${fieldClass} flex-1 border-emerald-300/20 focus:border-emerald-300/60`}
                    />
                    <input
                      type="time"
                      value={tempFormData.end_time}
                      onChange={(e) =>
                        setTempFormData((p) => ({
                          ...p,
                          end_time: e.target.value,
                        }))
                      }
                      className={`${fieldClass} flex-1 border-emerald-300/20 focus:border-emerald-300/60`}
                    />
                  </div>
                </div>

                {startDateTime.date === tempFormData.end_date &&
                  tempFormData.end_date && (
                    <div className="rounded-xl border border-cyan-300/30 bg-cyan-500/10 p-3 md:col-span-2">
                      <p className="text-xs text-slate-400">
                        {t.durationHours}
                      </p>
                      <p className="mt-1 text-lg font-semibold text-cyan-100">
                        {calculateDurationHours()}{" "}
                        {language === "ar" ? "ساعة" : "hours"}
                      </p>
                    </div>
                  )}
              </div>

              <div className="relative mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowTempCustodyModal(false)}
                  className="rounded-2xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm text-slate-200 transition hover:bg-white/10"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleTempCustodySubmit}
                  className="rounded-2xl border border-emerald-300/45 bg-emerald-500/20 px-5 py-2.5 text-sm font-semibold text-emerald-50 shadow-[0_0_24px_rgba(16,185,129,0.22)] transition hover:-translate-y-0.5 hover:bg-emerald-500/30"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    <Save className="h-4 w-4" />
                    {t.save}
                  </span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAssignModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xl"
            onClick={() => setShowAssignModal(false)}
          >
            <motion.div
              initial={{ y: 24, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 14, opacity: 0, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onClick={(event) => event.stopPropagation()}
              className={`relative w-full max-w-3xl rounded-3xl border border-white/10 bg-slate-950/75 p-6 ${tableTextClass} shadow-[0_0_60px_rgba(167,139,250,0.18)] backdrop-blur-xl`}
              dir={pageDir}
            >
              <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-l from-transparent via-violet-300/80 to-transparent" />
              <div className="pointer-events-none absolute -left-20 -top-20 h-56 w-56 rounded-full bg-violet-400/10 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-20 right-0 h-56 w-56 rounded-full bg-cyan-400/10 blur-3xl" />

              <div className="relative mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/10 px-3 py-1 text-xs text-violet-100">
                    <UserPlus className="h-3.5 w-3.5" />
                    Digital Custody Handover
                  </p>
                  <h3 className="neon-title text-xl font-semibold text-violet-100">
                    {t.assignCustody}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAssignModal(false)}
                  className="rounded-xl border border-white/15 bg-slate-900/60 p-2 text-slate-200 transition hover:border-violet-300/45 hover:text-violet-100"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="relative grid gap-4 md:grid-cols-2">
                <label className="text-sm text-slate-200">
                  {t.selectEmployee}
                  <select
                    value={selectedEmployeeId}
                    onChange={(event) =>
                      setSelectedEmployeeId(event.target.value)
                    }
                    className={`${fieldClass} border-violet-300/20 focus:border-violet-300/60 focus:shadow-[0_0_20px_rgba(167,139,250,0.18)]`}
                  >
                    <option value="">اختر الموظف المستلم</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>
                        {employee.full_name} -{" "}
                        {employee.job_title ?? "بدون مسمى وظيفي"}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200">
                  {t.selectAvailableAsset}
                  <select
                    value={selectedAvailableAssetId}
                    onChange={(event) =>
                      setSelectedAvailableAssetId(event.target.value)
                    }
                    className={`${fieldClass} border-violet-300/20 focus:border-violet-300/60 focus:shadow-[0_0_20px_rgba(167,139,250,0.18)]`}
                  >
                    <option value="">اختر أصل داخل المخزن</option>
                    {inventoryAssets.map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.displayTag} - {asset.displayName} -{" "}
                        {asset.displaySerial}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="relative mt-5 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="flex items-center gap-3 text-sm text-slate-200">
                  <ShieldCheck className="h-5 w-5 text-violet-200" />
                  <span>
                    سيتم نقل الأصل من المخزن إلى العهد الرقمية وتسجيل وقت
                    التسليم تلقائيا.
                  </span>
                </div>
              </div>

              <div className="relative mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowAssignModal(false)}
                  className="rounded-2xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm text-slate-200 transition hover:bg-white/10"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  onClick={handleAssignCustody}
                  disabled={isAssigningCustody}
                  className="rounded-2xl border border-violet-300/45 bg-violet-500/20 px-5 py-2.5 text-sm font-semibold text-violet-50 shadow-[0_0_24px_rgba(167,139,250,0.22)] transition hover:-translate-y-0.5 hover:bg-violet-500/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    {isAssigningCustody ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    {t.confirmHandover}
                  </span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showAddModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          >
            <motion.form
              initial={{ y: 24, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 14, opacity: 0, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 260, damping: 22 }}
              onSubmit={handleAddAsset}
              className="glass-panel max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl p-6"
            >
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
                    <PackageCheck className="h-3.5 w-3.5" />
                    Enterprise ITAM Intake
                  </p>
                  <h3 className="neon-title text-xl font-semibold text-cyan-100">
                    {editingAssetId
                      ? isArabic
                        ? "تعديل الأصل"
                        : "Edit Asset"
                      : t.addNewAsset}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeAssetModal}
                  className="rounded-xl border border-white/15 bg-slate-900/50 p-2 text-slate-200 transition hover:border-cyan-300/45 hover:text-cyan-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <label className="text-sm text-slate-200">
                  {t.assetName}
                  <input
                    value={formData.asset_name}
                    onChange={(event) =>
                      setFormData((prev) => ({
                        ...prev,
                        asset_name: event.target.value,
                      }))
                    }
                    disabled={!formData.category}
                    className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-55`}
                    placeholder="مثال: Dell Latitude 7440"
                  />
                </label>

                <label className="text-sm text-slate-200">
                  {t.internalAssetCode}
                  <input
                    value={formData.asset_tag}
                    disabled={true}
                    readOnly
                    className={`${fieldClass} cursor-not-allowed border-cyan-300/45 bg-cyan-500/10 font-semibold text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.18)] disabled:opacity-100 ${
                      isGeneratingAssetTag ? "animate-pulse" : ""
                    }`}
                    placeholder={
                      selectedCategory
                        ? "جاري توليد كود الأصل..."
                        : "اختر التصنيف لتوليد الكود"
                    }
                  />
                </label>

                <label className="text-sm text-slate-200">
                  {t.serialNumber}
                  <input
                    value={formData.serial_number}
                    onChange={(event) =>
                      setFormData((prev) => ({
                        ...prev,
                        serial_number: event.target.value,
                      }))
                    }
                    className={fieldClass}
                    placeholder="SN-XXXXXXXX"
                  />
                </label>

                <label className="text-sm text-slate-200">
                  {t.category}
                  <select
                    value={selectedCategory}
                    onChange={(event) => onCategoryChange(event.target.value)}
                    className={fieldClass}
                  >
                    <option value="">اختر تصنيف الأصل</option>
                    {hardwareCategories.map((categoryKey) => (
                      <option key={categoryKey} value={categoryKey}>
                        {fullAssetCatalog[categoryKey]?.label || categoryKey}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200">
                  {t.manufacturer}
                  <select
                    value={selectedManufacturer}
                    onChange={(event) =>
                      onManufacturerChange(event.target.value)
                    }
                    disabled={!selectedCategory}
                    className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-55`}
                  >
                    <option value="">اختر الشركة المصنعة</option>
                    {availableManufacturers.map((manufacturer) => (
                      <option key={manufacturer} value={manufacturer}>
                        {manufacturer}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200">
                  {t.model}
                  <select
                    value={selectedModel}
                    onChange={(event) => onModelChange(event.target.value)}
                    disabled={!selectedCategory || !selectedManufacturer}
                    className={`${fieldClass} disabled:cursor-not-allowed disabled:opacity-55`}
                  >
                    <option value="">
                      {selectedManufacturer
                        ? "اختر الموديل"
                        : "اختر الشركة أولاً"}
                    </option>
                    {availableModels.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-sm text-slate-200">
                  {t.warrantyEnd}
                  <input
                    type="date"
                    value={formData.warranty_end}
                    onChange={(event) =>
                      setFormData((prev) => ({
                        ...prev,
                        warranty_end: event.target.value,
                      }))
                    }
                    className={fieldClass}
                  />
                </label>

                <label className="text-sm text-slate-200">
                  {t.purchaseCost}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={formData.purchase_cost}
                    onChange={(event) =>
                      setFormData((prev) => ({
                        ...prev,
                        purchase_cost: event.target.value,
                      }))
                    }
                    className={fieldClass}
                    placeholder="0.00"
                  />
                  <AnimatePresence>
                    {valuationEstimate && (
                      <motion.p
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 6 }}
                        className="mt-2 rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-2 text-xs leading-6 text-emerald-100 shadow-[0_0_18px_rgba(16,185,129,0.18)] animate-pulse"
                      >
                        🟢 تحديث لايف من السوق المصري: السعر الأصلي{" "}
                        {valuationEstimate.originalPrice.toLocaleString(
                          "ar-EG"
                        )}{" "}
                        ج.م | القيمة الحالية بعد الإهلاك (60%):{" "}
                        {valuationEstimate.depreciatedPrice.toLocaleString(
                          "ar-EG"
                        )}{" "}
                        ج.م
                      </motion.p>
                    )}
                  </AnimatePresence>
                </label>

                <label className="text-sm text-slate-200">
                  {t.warehouseLocation}
                  <input
                    value={formData.warehouse_location}
                    onChange={(event) =>
                      setFormData((prev) => ({
                        ...prev,
                        warehouse_location: event.target.value,
                      }))
                    }
                    className={fieldClass}
                    placeholder="Main Store / Rack A3 / Shelf 02"
                  />
                </label>

                <label className="text-sm text-slate-200 md:col-span-2 xl:col-span-3">
                  {t.technicalSpecs}
                  <textarea
                    value={formData.technical_specs}
                    onChange={(event) =>
                      onTechnicalSpecsChange(event.target.value)
                    }
                    className={`${fieldClass} min-h-28 resize-y leading-6`}
                    placeholder="RAM: 16GB&#10;CPU: Intel Core i7&#10;Storage: 512GB NVMe"
                  />
                </label>
              </div>

              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={closeAssetModal}
                  className="rounded-xl border border-white/20 bg-slate-900/40 px-4 py-2.5 text-sm text-slate-200 transition hover:border-white/35"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl border border-cyan-300/45 bg-cyan-500/15 px-5 py-2.5 text-sm text-cyan-100 shadow-[0_0_22px_rgba(34,211,238,0.22)] transition hover:bg-cyan-500/25 disabled:opacity-70"
                >
                  <span className="inline-flex items-center justify-center gap-2">
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    {editingAssetId
                      ? isArabic
                        ? "حفظ التعديل"
                        : "Save Changes"
                      : t.saveAsset}
                  </span>
                </button>
              </div>
            </motion.form>
          </motion.div>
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
