"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { useLanguage } from "@/context/LanguageContext";
import {
  ArrowLeft,
  Bot,
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  Loader2,
  MessageCircle,
  Plus,
  RefreshCw,
  Send,
  Target,
  Trash2,
  Upload,
  UserRoundCheck,
  Users2,
  X,
} from "lucide-react";
import { motion } from "framer-motion";

type CrmModule = "accounts" | "contacts" | "leads" | "opportunities";

type CrmRecord = {
  id: string;
  module: CrmModule;
  attributes: Record<string, unknown>;
  raw?: unknown;
};

type ModuleConfig = {
  key: CrmModule;
  label: string;
  suiteLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  statusField: string;
  statusOptions: string[];
  columns: Array<{
    key: string;
    label: string;
    fallback?: string[];
    format?: (value: unknown, row: CrmRecord) => string;
  }>;
  createFields: Array<{
    key: string;
    label: string;
    placeholder: string;
    type?: "text" | "number" | "email" | "tel";
  }>;
};

const moduleConfigs: ModuleConfig[] = [
  {
    key: "accounts",
    label: "Accounts",
    suiteLabel: "Corporate account entities",
    icon: Building2,
    accent: "cyan",
    statusField: "account_type",
    statusOptions: ["Customer", "Partner", "Prospect", "Vendor"],
    columns: [
      { key: "name", label: "Account Name" },
      { key: "account_type", label: "Type" },
      { key: "industry", label: "Industry" },
      { key: "phone_office", label: "Office Phone", fallback: ["phone"] },
      { key: "billing_address_city", label: "City", fallback: ["city"] },
    ],
    createFields: [
      { key: "name", label: "Account Name", placeholder: "Mega Trust KSA" },
      { key: "account_type", label: "Type", placeholder: "Customer" },
      { key: "industry", label: "Industry", placeholder: "Technology" },
      { key: "phone_office", label: "Phone", placeholder: "+966..." },
    ],
  },
  {
    key: "contacts",
    label: "Contacts",
    suiteLabel: "Active customer contacts",
    icon: Users2,
    accent: "emerald",
    statusField: "lead_source",
    statusOptions: ["Website", "Phone", "Campaign", "Referral"],
    columns: [
      { key: "name", label: "Contact Name", fallback: ["full_name"] },
      { key: "account_name", label: "Account" },
      { key: "phone_mobile", label: "Mobile", fallback: ["phone"] },
      { key: "email1", label: "Email", fallback: ["email"] },
      { key: "lead_source", label: "Source" },
    ],
    createFields: [
      { key: "first_name", label: "First Name", placeholder: "Fahad" },
      { key: "last_name", label: "Last Name", placeholder: "Al-Otaibi" },
      { key: "phone_mobile", label: "Mobile", placeholder: "+966...", type: "tel" },
      { key: "email1", label: "Email", placeholder: "client@example.com", type: "email" },
    ],
  },
  {
    key: "leads",
    label: "Leads",
    suiteLabel: "Pipeline intake",
    icon: Target,
    accent: "amber",
    statusField: "status",
    statusOptions: ["New", "Assigned", "In Process", "Converted", "Dead"],
    columns: [
      { key: "name", label: "Lead Name" },
      { key: "lead_source", label: "Lead Source" },
      { key: "status", label: "Status" },
      { key: "phone_mobile", label: "Mobile", fallback: ["phone"] },
      { key: "primary_address_city", label: "City", fallback: ["city"] },
    ],
    createFields: [
      { key: "first_name", label: "First Name", placeholder: "Yasser" },
      { key: "last_name", label: "Last Name", placeholder: "Al-Ghamdi" },
      { key: "phone_mobile", label: "Mobile", placeholder: "+966...", type: "tel" },
      { key: "lead_source", label: "Lead Source", placeholder: "Campaign" },
      { key: "status", label: "Status", placeholder: "New" },
    ],
  },
  {
    key: "opportunities",
    label: "Opportunities",
    suiteLabel: "Revenue deals",
    icon: BriefcaseBusiness,
    accent: "violet",
    statusField: "sales_stage",
    statusOptions: [
      "Prospecting",
      "Qualification",
      "Proposal/Price Quote",
      "Negotiation/Review",
      "Closed Won",
      "Closed Lost",
    ],
    columns: [
      { key: "name", label: "Opportunity" },
      { key: "account_name", label: "Account" },
      { key: "sales_stage", label: "Deal Stage" },
      {
        key: "amount",
        label: "Revenue Amount",
        format: (value) =>
          new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "SAR",
            maximumFractionDigits: 0,
          }).format(Number(value || 0)),
      },
      { key: "date_closed", label: "Close Date" },
    ],
    createFields: [
      { key: "name", label: "Opportunity Name", placeholder: "Fleet Dash Cam Deal" },
      { key: "account_name", label: "Account", placeholder: "KSA Customer" },
      { key: "sales_stage", label: "Stage", placeholder: "Prospecting" },
      { key: "amount", label: "Amount", placeholder: "25000", type: "number" },
    ],
  },
];

/** Agents that own SuiteCRM records (have an assigned_user_id) — leads are assigned to one of them. */
const LEAD_ASSIGN_AGENTS = [
  { username: "m_5000", label: "Noura Raafat — Birdie KSA", suiteCrmUserId: "1b486929-d514-01ae-0141-6a36a5c7e935" },
  { username: "m_4058", label: "Mariam Mohamed — Sanad EGY", suiteCrmUserId: "a163c176-8be0-b7a6-4d65-6a38389a9976" },
  { username: "m_748", label: "Esraa Ahmed — Sanad EGY", suiteCrmUserId: "c47dc84e-0cf4-f396-d6ee-6a382241005b" },
];

/** Which agent (username) currently owns this record, by matching assigned_user_id. */
function agentUsernameForRecord(record: CrmRecord) {
  const assigned = String(record.attributes.assigned_user_id || "");
  return LEAD_ASSIGN_AGENTS.find((agent) => agent.suiteCrmUserId === assigned)?.username || "";
}

type ImportRow = Record<string, unknown>;
type ImportResult = {
  created: number;
  skipped: number;
  failed: number;
  total: number;
  errors?: Array<{ row: number; message: string }>;
};

type RevenueAgent = {
  username: string;
  displayName: string;
  brand: string | null;
  currency: "EGP" | "SAR";
  total: number;
  deals: number;
};
type RevenueData = {
  agents: RevenueAgent[];
  totals: { EGP: number; SAR: number };
};

const REVENUE_PERIODS: Array<{ key: "today" | "month" | "all"; ar: string; en: string }> = [
  { key: "today", ar: "اليوم", en: "Today" },
  { key: "month", ar: "هذا الشهر", en: "This month" },
  { key: "all", ar: "الكل", en: "All" },
];

type CrmUser = {
  id: string;
  user_name: string;
  full_name: string;
  status: string;
  is_admin: number;
};

function formatMoney(value: number, currency: "EGP" | "SAR", isAr: boolean) {
  const symbol = currency === "SAR" ? (isAr ? "ر.س" : "SAR") : isAr ? "ج.م" : "EGP";
  return `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value)} ${symbol}`;
}

const accentClasses: Record<string, string> = {
  cyan: "border-cyan-300/30 bg-cyan-500/10 text-cyan-100",
  emerald: "border-emerald-300/30 bg-emerald-500/10 text-emerald-100",
  amber: "border-amber-300/30 bg-amber-500/10 text-amber-100",
  violet: "border-violet-300/30 bg-violet-500/10 text-violet-100",
};

function getAttribute(record: CrmRecord, key: string, fallbacks: string[] = []) {
  const keys = [key, ...fallbacks];
  for (const item of keys) {
    const value = record.attributes[item];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      return value;
    }
  }

  if (key === "name") {
    const firstName = String(record.attributes.first_name || "");
    const lastName = String(record.attributes.last_name || "");
    const joined = `${firstName} ${lastName}`.trim();
    if (joined) return joined;
  }

  return "";
}

function getPhone(record: CrmRecord) {
  return String(
    getAttribute(record, "phone_mobile", [
      "phone",
      "mobile",
      "phone_work",
      "phone_office",
      "phone_home",
    ]) || "",
  );
}

function getDisplayName(record: CrmRecord) {
  return String(getAttribute(record, "name", ["full_name", "account_name"]) || "CRM Record");
}

export default function CrmManagePage() {
  const { language } = useLanguage();
  const isAr = language === "ar";
  const t = (ar: string, en: string) => (isAr ? ar : en);

  const [activeModule, setActiveModule] = useState<CrmModule>("accounts");
  const [recordsByModule, setRecordsByModule] = useState<Record<CrmModule, CrmRecord[]>>({
    accounts: [],
    contacts: [],
    leads: [],
    opportunities: [],
  });
  const [isLoading, setIsLoading] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<Record<string, string>>({});
  const [createAgent, setCreateAgent] = useState(LEAD_ASSIGN_AGENTS[0].username);
  const [busyLeadId, setBusyLeadId] = useState<string | null>(null);

  // Delete requires the admin delete password.
  const [deleteTarget, setDeleteTarget] = useState<CrmRecord | null>(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [whatsAppRecord, setWhatsAppRecord] = useState<CrmRecord | null>(null);
  const [whatsAppMessage, setWhatsAppMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  // ── Bulk leads import (Excel) ──
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importAgent, setImportAgent] = useState(LEAD_ASSIGN_AGENTS[0].username);
  const [importError, setImportError] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);

  // ── Call-center revenue (Closed Won opportunities) ──
  const [revenuePeriod, setRevenuePeriod] = useState<"today" | "month" | "all">("month");
  const [revenue, setRevenue] = useState<RevenueData | null>(null);
  const [isRevenueLoading, setIsRevenueLoading] = useState(false);

  // ── CRM users (SuiteCRM users table) ──
  const [crmUsers, setCrmUsers] = useState<CrmUser[]>([]);
  const [isUsersLoading, setIsUsersLoading] = useState(false);
  const [isUserCreateOpen, setIsUserCreateOpen] = useState(false);
  const [userForm, setUserForm] = useState({ userName: "", firstName: "", lastName: "", isAdmin: false });
  const [isCreatingUser, setIsCreatingUser] = useState(false);
  const [userCreateError, setUserCreateError] = useState("");
  const [newUserId, setNewUserId] = useState("");
  const [copiedId, setCopiedId] = useState("");

  const activeConfig =
    moduleConfigs.find((config) => config.key === activeModule) || moduleConfigs[0];
  const activeRecords = recordsByModule[activeModule];

  const stats = useMemo(() => {
    const opportunitiesValue = recordsByModule.opportunities.reduce((total, record) => {
      return total + Number(record.attributes.amount || 0);
    }, 0);

    return [
      {
        label: "Total Accounts",
        value: recordsByModule.accounts.length,
        icon: Building2,
        className: "border-cyan-300/25 bg-cyan-500/10 text-cyan-100",
      },
      {
        label: "Active Contacts",
        value: recordsByModule.contacts.length,
        icon: UserRoundCheck,
        className: "border-emerald-300/25 bg-emerald-500/10 text-emerald-100",
      },
      {
        label: "Leads Pipeline",
        value: recordsByModule.leads.length,
        icon: Target,
        className: "border-amber-300/25 bg-amber-500/10 text-amber-100",
      },
      {
        label: "Opportunities Value",
        value: new Intl.NumberFormat("en-US", {
          style: "currency",
          currency: "SAR",
          notation: "compact",
          maximumFractionDigits: 1,
        }).format(opportunitiesValue),
        icon: BriefcaseBusiness,
        className: "border-violet-300/25 bg-violet-500/10 text-violet-100",
      },
    ];
  }, [recordsByModule]);

  async function fetchModule(module: CrmModule) {
    setIsLoading(true);
    setStatusMessage("");

    try {
      const response = await fetch(`/api/crm/${module}?all=true`, { cache: "no-store" });
      const payload = (await response.json()) as {
        ok: boolean;
        records?: CrmRecord[];
        message?: string;
      };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || `Unable to load ${module}`);
      }

      setRecordsByModule((current) => ({
        ...current,
        [module]: payload.records || [],
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown CRM loading error";
      setStatusMessage(message);
    } finally {
      setIsLoading(false);
    }
  }

  async function fetchRevenue(period: "today" | "month" | "all") {
    setIsRevenueLoading(true);
    try {
      const response = await fetch(`/api/crm/revenue?period=${period}`, { cache: "no-store" });
      const payload = (await response.json()) as {
        ok: boolean;
        agents?: RevenueAgent[];
        totals?: { EGP: number; SAR: number };
      };
      if (response.ok && payload.ok) {
        setRevenue({
          agents: payload.agents || [],
          totals: payload.totals || { EGP: 0, SAR: 0 },
        });
      }
    } catch {
      // silent — revenue panel is non-blocking
    } finally {
      setIsRevenueLoading(false);
    }
  }

  async function fetchCrmUsers() {
    setIsUsersLoading(true);
    try {
      const response = await fetch("/api/crm/users", { cache: "no-store" });
      const payload = (await response.json()) as { ok: boolean; users?: CrmUser[] };
      if (response.ok && payload.ok) setCrmUsers(payload.users || []);
    } catch {
      // non-blocking
    } finally {
      setIsUsersLoading(false);
    }
  }

  async function handleCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userForm.userName.trim()) {
      setUserCreateError(t("اسم المستخدم مطلوب.", "Username is required."));
      return;
    }
    setIsCreatingUser(true);
    setUserCreateError("");
    setNewUserId("");
    try {
      const response = await fetch("/api/crm/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(userForm),
      });
      const payload = (await response.json()) as { ok: boolean; id?: string; message?: string };
      if (!response.ok || !payload.ok || !payload.id) {
        throw new Error(payload.message || t("تعذّر إنشاء اليوزر", "Could not create user"));
      }
      setNewUserId(payload.id);
      setStatusMessage(
        isAr
          ? `تم إنشاء يوزر CRM: ${userForm.userName} — ID: ${payload.id}`
          : `CRM user created: ${userForm.userName} — ID: ${payload.id}`,
      );
      setUserForm({ userName: "", firstName: "", lastName: "", isAdmin: false });
      void fetchCrmUsers();
    } catch (error) {
      setUserCreateError(error instanceof Error ? error.message : t("تعذّر إنشاء اليوزر", "Could not create user"));
    } finally {
      setIsCreatingUser(false);
    }
  }

  function copyUserId(id: string) {
    void navigator.clipboard?.writeText(id);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(""), 1500);
  }

  useEffect(() => {
    void fetchRevenue(revenuePeriod);
  }, [revenuePeriod]);

  useEffect(() => {
    void fetchCrmUsers();
  }, []);

  useEffect(() => {
    void fetchModule(activeModule);
  }, [activeModule]);

  useEffect(() => {
    moduleConfigs.forEach((config) => {
      if (config.key !== activeModule) void fetchModule(config.key);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openCreateModal() {
    const seed = activeConfig.createFields.reduce<Record<string, string>>((acc, field) => {
      acc[field.key] = "";
      return acc;
    }, {});
    setCreateForm(seed);
    setCreateAgent(LEAD_ASSIGN_AGENTS[0].username);
    setIsCreateOpen(true);
  }

  async function handleCreateRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatusMessage("");

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      // Assign the new record to the chosen agent (persists as assigned_user_id in SuiteCRM).
      headers["x-ops-username"] = createAgent;

      const response = await fetch(`/api/crm/${activeModule}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ attributes: createForm }),
      });
      const payload = (await response.json()) as {
        ok: boolean;
        record?: CrmRecord;
        message?: string;
      };

      if (!response.ok || !payload.ok || !payload.record) {
        throw new Error(payload.message || "Unable to create CRM record");
      }

      setRecordsByModule((current) => ({
        ...current,
        [activeModule]: [payload.record as CrmRecord, ...current[activeModule]],
      }));
      setIsCreateOpen(false);
      setStatusMessage("CRM record created successfully.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown create error";
      setStatusMessage(message);
    }
  }

  async function handleStatusChange(record: CrmRecord, value: string) {
    setStatusMessage("");
    const patch = { [activeConfig.statusField]: value };

    setRecordsByModule((current) => ({
      ...current,
      [activeModule]: current[activeModule].map((item) =>
        item.id === record.id
          ? { ...item, attributes: { ...item.attributes, ...patch } }
          : item,
      ),
    }));

    try {
      const response = await fetch(`/api/crm/${activeModule}/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attributes: patch }),
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to update CRM status");
      }

      setStatusMessage("Status updated in SuiteCRM.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown update error";
      setStatusMessage(message);
      void fetchModule(activeModule);
    }
  }

  async function handleAssignRecord(record: CrmRecord, agentUsername: string) {
    if (!agentUsername) return;
    setBusyLeadId(record.id);
    setStatusMessage("");
    const module = activeModule;
    const agent = LEAD_ASSIGN_AGENTS.find((a) => a.username === agentUsername);

    try {
      const response = await fetch(`/api/crm/${module}/${record.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentUsername }),
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };
      if (!response.ok || !payload.ok) throw new Error(payload.message || t("تعذّر التعيين", "Assignment failed"));

      setRecordsByModule((current) => ({
        ...current,
        [module]: current[module].map((item) =>
          item.id === record.id
            ? {
                ...item,
                attributes: { ...item.attributes, assigned_user_id: agent?.suiteCrmUserId || "" },
              }
            : item,
        ),
      }));
      setStatusMessage(
        isAr
          ? `تم التعيين إلى ${agent?.label || agentUsername} في الـ CRM.`
          : `Assigned to ${agent?.label || agentUsername} in the CRM.`,
      );
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : t("تعذّر التعيين", "Assignment failed"));
      void fetchModule(module);
    } finally {
      setBusyLeadId(null);
    }
  }

  function handleDeleteRecord(record: CrmRecord) {
    // Open the password modal — deletes require the admin delete password.
    setDeleteTarget(record);
    setDeletePassword("");
    setDeleteError("");
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const record = deleteTarget;
    const label = getDisplayName(record);
    const module = activeModule;

    if (!deletePassword.trim()) {
      setDeleteError(t("اكتب باسورد المسح.", "Enter the delete password."));
      return;
    }

    setIsDeleting(true);
    setDeleteError("");
    try {
      const response = await fetch(`/api/crm/${module}/${record.id}`, {
        method: "DELETE",
        headers: { "x-delete-password": deletePassword },
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };
      if (response.status === 403) {
        throw new Error(payload.message || t("باسورد المسح غير صحيح.", "Wrong delete password."));
      }
      if (!response.ok || !payload.ok) throw new Error(payload.message || t("تعذّر الحذف", "Delete failed"));

      setRecordsByModule((current) => ({
        ...current,
        [module]: current[module].filter((item) => item.id !== record.id),
      }));
      setStatusMessage(isAr ? `تم حذف "${label}" من الـ CRM.` : `Deleted "${label}" from the CRM.`);
      setDeleteTarget(null);
      setDeletePassword("");
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : t("تعذّر الحذف", "Delete failed"));
    } finally {
      setIsDeleting(false);
    }
  }

  async function handleWhatsAppSend() {
    if (!whatsAppRecord) return;
    setStatusMessage("");

    try {
      const response = await fetch("/api/crm/whatsapp-notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: getPhone(whatsAppRecord),
          name: getDisplayName(whatsAppRecord),
          message: whatsAppMessage,
        }),
      });
      const payload = (await response.json()) as { ok: boolean; message?: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to send WhatsApp message");
      }

      setWhatsAppRecord(null);
      setWhatsAppMessage("");
      setStatusMessage("WhatsApp message sent successfully.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown WhatsApp error";
      setStatusMessage(message);
    }
  }

  function openImport() {
    setImportRows([]);
    setImportFileName("");
    setImportError("");
    setImportResult(null);
    setIsImportOpen(true);
  }

  async function parseImportFile(file: File) {
    setImportError("");
    setImportResult(null);
    setImportRows([]);
    setImportFileName(file.name);
    setIsParsing(true);

    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) throw new Error(t("الملف لا يحتوي على أي ورقة عمل.", "The file has no worksheet."));
      const sheet = workbook.Sheets[firstSheet];
      const rows = XLSX.utils.sheet_to_json<ImportRow>(sheet, { defval: "", raw: false });
      const cleaned = rows.filter((row) =>
        Object.values(row).some((value) => String(value ?? "").trim() !== ""),
      );
      if (!cleaned.length) throw new Error(t("لم يتم العثور على صفوف بيانات في الملف.", "No data rows found in the file."));
      setImportRows(cleaned);
    } catch (error) {
      const message = error instanceof Error ? error.message : t("تعذّر قراءة الملف.", "Could not read the file.");
      setImportError(message);
    } finally {
      setIsParsing(false);
    }
  }

  async function submitImport() {
    if (!importRows.length) return;
    setIsImporting(true);
    setImportError("");
    setImportResult(null);

    try {
      const response = await fetch("/api/crm/leads/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: importRows, agentUsername: importAgent }),
      });
      const payload = (await response.json()) as ImportResult & { ok: boolean; message?: string };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.message || t("تعذّر استيراد الليدز.", "Could not import leads."));
      }

      setImportResult({
        created: payload.created,
        skipped: payload.skipped,
        failed: payload.failed,
        total: payload.total,
        errors: payload.errors,
      });
      setStatusMessage(
        isAr
          ? `تم استيراد ${payload.created} ليد بنجاح إلى الـ CRM.`
          : `Imported ${payload.created} leads into the CRM.`,
      );
      void fetchModule("leads");
    } catch (error) {
      const message = error instanceof Error ? error.message : t("تعذّر استيراد الليدز.", "Could not import leads.");
      setImportError(message);
    } finally {
      setIsImporting(false);
    }
  }

  async function downloadTemplate() {
    const XLSX = await import("xlsx");
    const sample = [
      {
        "الاسم": "أحمد محمد",
        "الرقم": "01000000000",
        "المدينة": "الرياض",
        "المصدر": "حملة",
        "الحالة": "New",
        "ملاحظات": "مهتم بالمنتج",
      },
    ];
    const sheet = XLSX.utils.json_to_sheet(sample);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Leads");
    XLSX.writeFile(workbook, "leads-template.xlsx");
  }

  return (
    <div className="space-y-6 text-slate-100">
      <section className="relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-slate-950/80 p-6 shadow-[0_0_70px_rgba(34,211,238,0.12)] backdrop-blur-2xl">
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(34,211,238,0.07)_1px,transparent_1px),linear-gradient(90deg,rgba(16,185,129,0.04)_1px,transparent_1px)] bg-[size:32px_32px] opacity-40" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative">
          <Link
            href="/dashboard/crm"
            className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-100"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to CRM Gateway
          </Link>
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 font-mono text-xs uppercase tracking-[0.18em] text-cyan-100">
            <Bot className="h-3.5 w-3.5" />
            SuiteCRM V8 Control Center
          </p>
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="text-3xl font-black text-white sm:text-5xl">
                CRM Management Hub
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-300">
                Centralized SuiteCRM workspace for Accounts, Contacts, Leads, Opportunities,
                status control, and WhatsApp quick actions through Evolution API.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void fetchModule(activeModule)}
                className="inline-flex items-center gap-2 rounded-2xl border border-cyan-300/25 bg-cyan-500/10 px-4 py-3 text-sm font-bold text-cyan-100 transition hover:bg-cyan-500/20"
              >
                <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 rounded-2xl border border-emerald-300/30 bg-emerald-500/15 px-4 py-3 text-sm font-black text-emerald-100 transition hover:bg-emerald-500/25"
              >
                <Plus className="h-4 w-4" />
                New {activeConfig.label.slice(0, -1)}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {stats.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className={`rounded-3xl border p-5 backdrop-blur-xl ${item.className}`}
            >
              <div className="flex items-center justify-between">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] opacity-80">
                  {item.label}
                </p>
                <Icon className="h-5 w-5" />
              </div>
              <p className="mt-5 text-3xl font-black text-white">{item.value}</p>
              <p className="mt-2 inline-flex items-center gap-2 text-xs font-bold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Live SuiteCRM bridge
              </p>
            </div>
          );
        })}
      </section>

      <section
        dir={isAr ? "rtl" : "ltr"}
        className="rounded-3xl border border-emerald-300/20 bg-slate-950/70 p-5 backdrop-blur-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-300">
              Call Center Revenue
            </p>
            <h2 className="mt-1 text-xl font-black text-white">
              {t("💰 إيرادات الكول سنتر (صفقات مغلقة)", "💰 Call center revenue (closed deals)")}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {t(
                "مجموع الصفقات الرابحة (Closed Won) المسجّلة من مكالمات الأجنتس.",
                "Total of Closed-Won deals recorded from agents' calls.",
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isRevenueLoading && <Loader2 className="h-4 w-4 animate-spin text-emerald-200" />}
            <div className="flex rounded-2xl border border-white/10 bg-white/[0.03] p-1">
              {REVENUE_PERIODS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setRevenuePeriod(item.key)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    revenuePeriod === item.key
                      ? "bg-emerald-500/20 text-emerald-100"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t(item.ar, item.en)}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 p-4">
            <p className="text-xs font-bold text-emerald-200/80">{t("سند مصر (بالجنيه)", "Sanad Egypt (EGP)")}</p>
            <p className="mt-2 text-3xl font-black text-white">
              {formatMoney(revenue?.totals.EGP || 0, "EGP", isAr)}
            </p>
          </div>
          <div className="rounded-2xl border border-sky-300/25 bg-sky-500/10 p-4">
            <p className="text-xs font-bold text-sky-200/80">{t("بيردي السعودية (بالريال)", "Birdie KSA (SAR)")}</p>
            <p className="mt-2 text-3xl font-black text-white">
              {formatMoney(revenue?.totals.SAR || 0, "SAR", isAr)}
            </p>
          </div>
        </div>

        {revenue && revenue.agents.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[420px] text-right text-sm">
              <thead className="bg-white/[0.035] text-xs uppercase tracking-[0.12em] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-bold">{t("الأجنت", "Agent")}</th>
                  <th className="px-4 py-3 font-bold">{t("المنتج", "Product")}</th>
                  <th className="px-4 py-3 font-bold">{t("عدد الصفقات", "Deals")}</th>
                  <th className="px-4 py-3 font-bold">{t("الإجمالي", "Total")}</th>
                </tr>
              </thead>
              <tbody>
                {revenue.agents.map((agent) => (
                  <tr key={agent.username} className="border-t border-white/10 text-slate-200">
                    <td className="px-4 py-3 font-bold text-white">{agent.displayName}</td>
                    <td className="px-4 py-3">
                      {agent.brand === "birdie" ? t("بيردي", "Birdie") : t("سند", "Sanad")}
                    </td>
                    <td className="px-4 py-3">{agent.deals}</td>
                    <td className="px-4 py-3 font-black text-emerald-200">
                      {formatMoney(agent.total, agent.currency, isAr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !isRevenueLoading && (
            <p className="mt-4 text-center text-xs text-slate-500">
              {t("لا توجد صفقات مغلقة في هذه الفترة بعد.", "No closed deals in this period yet.")}
            </p>
          )
        )}
      </section>

      {statusMessage && (
        <div className="rounded-3xl border border-amber-300/25 bg-amber-500/10 px-5 py-4 text-sm font-semibold text-amber-100">
          {statusMessage}
        </div>
      )}

      <section
        dir={isAr ? "rtl" : "ltr"}
        className="rounded-3xl border border-sky-300/20 bg-slate-950/70 p-5 backdrop-blur-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-sky-300">CRM Users</p>
            <h2 className="mt-1 text-xl font-black text-white">{t("👤 مستخدمو الـ CRM", "👤 CRM Users")}</h2>
            <p className="mt-1 text-xs text-slate-400">
              {t(
                "أنشئ مستخدم SuiteCRM جديد، وانسخ الـ User ID لربطه بأجنت الكول سنتر.",
                "Create a new SuiteCRM user and copy its User ID to link it to a call-center agent.",
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isUsersLoading && <Loader2 className="h-4 w-4 animate-spin text-sky-200" />}
            <button
              type="button"
              onClick={() => {
                setUserForm({ userName: "", firstName: "", lastName: "", isAdmin: false });
                setUserCreateError("");
                setNewUserId("");
                setIsUserCreateOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-2xl border border-sky-300/30 bg-sky-500/15 px-4 py-2.5 text-sm font-black text-sky-100 transition hover:bg-sky-500/25"
            >
              <Plus className="h-4 w-4" />
              {t("إنشاء يوزر CRM", "Create CRM user")}
            </button>
          </div>
        </div>

        {crmUsers.length > 0 ? (
          <div className="mt-4 max-h-[320px] overflow-y-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[520px] text-start text-sm">
              <thead className="sticky top-0 bg-slate-950 text-xs uppercase tracking-[0.12em] text-slate-400">
                <tr>
                  <th className="px-4 py-3 font-bold">{t("الاسم", "Name")}</th>
                  <th className="px-4 py-3 font-bold">{t("اسم المستخدم", "Username")}</th>
                  <th className="px-4 py-3 font-bold">User ID</th>
                  <th className="px-4 py-3 font-bold">{t("الحالة", "Status")}</th>
                </tr>
              </thead>
              <tbody>
                {crmUsers.map((user) => (
                  <tr key={user.id} className="border-t border-white/10 text-slate-200">
                    <td className="px-4 py-3 font-bold text-white">
                      {user.full_name}
                      {user.is_admin ? (
                        <span className="ms-2 rounded-full border border-amber-300/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-black text-amber-200">
                          admin
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400" dir="ltr">
                      {user.user_name}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => copyUserId(user.id)}
                        title={t("نسخ الـ ID", "Copy ID")}
                        className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-sky-200 transition hover:bg-white/[0.08]"
                        dir="ltr"
                      >
                        {copiedId === user.id ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                        ) : null}
                        {user.id}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full border border-emerald-300/25 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-bold text-emerald-100">
                        {user.status || "—"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !isUsersLoading && (
            <p className="mt-4 text-center text-xs text-slate-500">{t("لا يوجد مستخدمون بعد.", "No users yet.")}</p>
          )
        )}
      </section>

      <section className="rounded-3xl border border-white/10 bg-slate-950/65 p-4 backdrop-blur-2xl">
        <div className="mb-5 grid gap-3 md:grid-cols-4">
          {moduleConfigs.map((config) => {
            const Icon = config.icon;
            const isActive = activeModule === config.key;
            return (
              <button
                key={config.key}
                type="button"
                onClick={() => setActiveModule(config.key)}
                className={`rounded-2xl border p-4 text-left transition ${
                  isActive
                    ? accentClasses[config.accent]
                    : "border-white/10 bg-white/[0.035] text-slate-300 hover:border-cyan-300/30 hover:bg-cyan-500/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  <Icon className="h-5 w-5" />
                  <span className="rounded-full border border-white/10 bg-slate-950/55 px-2 py-0.5 text-[11px]">
                    {recordsByModule[config.key].length}
                  </span>
                </div>
                <p className="mt-4 text-lg font-black text-white">{config.label}</p>
                <p className="mt-1 text-xs text-slate-400">{config.suiteLabel}</p>
              </button>
            );
          })}
        </div>

        <div className="overflow-hidden rounded-3xl border border-white/10 bg-slate-950/70">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                {activeConfig.label} Data Grid
              </p>
              <h2 className="mt-1 text-xl font-black text-white">
                {activeConfig.label} Records
              </h2>
            </div>
            <div className="flex items-center gap-3">
              {isLoading && <Loader2 className="h-5 w-5 animate-spin text-cyan-200" />}
              {activeModule === "leads" && (
                <button
                  type="button"
                  onClick={openImport}
                  className="inline-flex items-center gap-2 rounded-2xl border border-amber-300/35 bg-amber-500/15 px-4 py-2.5 text-sm font-black text-amber-100 transition hover:bg-amber-500/25"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  {t("استيراد ليدز من Excel", "Import leads from Excel")}
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-white/[0.035] text-xs uppercase tracking-[0.12em] text-slate-400">
                <tr>
                  {activeConfig.columns.map((column) => (
                    <th key={column.key} className="px-5 py-4 font-bold">
                      {column.label}
                    </th>
                  ))}
                  <th className="px-5 py-4 font-bold">Quick Actions</th>
                </tr>
              </thead>
              <tbody>
                {activeRecords.map((record) => (
                  <tr
                    key={record.id}
                    className="border-t border-white/10 transition hover:bg-cyan-500/[0.045]"
                  >
                    {activeConfig.columns.map((column) => {
                      const value = getAttribute(record, column.key, column.fallback);
                      return (
                        <td key={column.key} className="px-5 py-4 text-slate-200">
                          {column.format ? column.format(value, record) : String(value || "-")}
                        </td>
                      );
                    })}
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setWhatsAppRecord(record);
                            setWhatsAppMessage(
                              `Hello ${getDisplayName(record)}, this is MegaTrust CRM support.`,
                            );
                          }}
                          disabled={!getPhone(record)}
                          className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/25 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-100 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <MessageCircle className="h-4 w-4" />
                          WhatsApp
                        </button>
                        <select
                          value={String(getAttribute(record, activeConfig.statusField) || "")}
                          onChange={(event) =>
                            void handleStatusChange(record, event.target.value)
                          }
                          className="rounded-xl border border-white/10 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-slate-100 outline-none transition focus:border-cyan-300/50"
                        >
                          <option value="">Set Status</option>
                          {activeConfig.statusOptions.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>

                        <select
                          value={agentUsernameForRecord(record)}
                          disabled={busyLeadId === record.id}
                          onChange={(event) => void handleAssignRecord(record, event.target.value)}
                          title={t("تعيين إلى يوزر", "Assign to user")}
                          className="rounded-xl border border-emerald-300/25 bg-slate-950/90 px-3 py-2 text-xs font-semibold text-emerald-100 outline-none transition focus:border-emerald-300/50 disabled:opacity-40"
                        >
                          <option value="">{t("تعيين إلى…", "Assign to…")}</option>
                          {LEAD_ASSIGN_AGENTS.map((agent) => (
                            <option key={agent.username} value={agent.username}>
                              {agent.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecord(record)}
                          disabled={busyLeadId === record.id}
                          title={t("حذف من الـ CRM", "Delete from CRM")}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-300/25 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {busyLeadId === record.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!isLoading && activeRecords.length === 0 && (
            <div className="p-10 text-center text-sm text-slate-400">
              No {activeConfig.label.toLowerCase()} records loaded yet.
            </div>
          )}
        </div>
      </section>

      {isCreateOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setIsCreateOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateRecord}
            className="w-full max-w-2xl rounded-3xl border border-cyan-300/20 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(34,211,238,0.18)]"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                  Create SuiteCRM Record
                </p>
                <h3 className="mt-2 text-2xl font-black text-white">
                  New {activeConfig.label.slice(0, -1)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {activeConfig.createFields.map((field) => (
                <label key={field.key} className="text-sm font-bold text-slate-200">
                  {field.label}
                  <input
                    type={field.type || "text"}
                    value={createForm[field.key] || ""}
                    onChange={(event) =>
                      setCreateForm((current) => ({
                        ...current,
                        [field.key]: event.target.value,
                      }))
                    }
                    placeholder={field.placeholder}
                    className="mt-2 w-full rounded-2xl border border-cyan-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-300/60"
                  />
                </label>
              ))}
            </div>

            {(
              <label className="mt-4 block text-sm font-bold text-slate-200" dir={isAr ? "rtl" : "ltr"}>
                <span className="inline-flex items-center gap-2">
                  <UserRoundCheck className="h-4 w-4 text-emerald-300" />
                  {t("تعيين إلى (اليوزر المسؤول)", "Assign to (responsible user)")}
                </span>
                <select
                  value={createAgent}
                  onChange={(event) => setCreateAgent(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-emerald-300/25 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-emerald-300/60"
                >
                  {LEAD_ASSIGN_AGENTS.map((agent) => (
                    <option key={agent.username} value={agent.username}>
                      {agent.label}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="submit"
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-black text-emerald-100 transition hover:bg-emerald-500/25"
            >
              <Edit3 className="h-4 w-4" />
              Create in SuiteCRM
            </button>
          </form>
        </motion.div>
      )}

      {whatsAppRecord && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setWhatsAppRecord(null);
          }}
        >
          <div className="w-full max-w-xl rounded-3xl border border-emerald-300/25 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(16,185,129,0.18)]">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-300">
                  Evolution API Quick Message
                </p>
                <h3 className="mt-2 text-2xl font-black text-white">
                  WhatsApp to {getDisplayName(whatsAppRecord)}
                </h3>
                <p className="mt-1 text-sm text-slate-400">{getPhone(whatsAppRecord)}</p>
              </div>
              <button
                type="button"
                onClick={() => setWhatsAppRecord(null)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <textarea
              value={whatsAppMessage}
              onChange={(event) => setWhatsAppMessage(event.target.value)}
              rows={5}
              className="w-full rounded-2xl border border-emerald-300/20 bg-slate-950/80 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-emerald-300/60"
            />

            <button
              type="button"
              onClick={() => void handleWhatsAppSend()}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-black text-emerald-100 transition hover:bg-emerald-500/25"
            >
              <Send className="h-4 w-4" />
              Send WhatsApp Message
            </button>
          </div>
        </motion.div>
      )}

      {isImportOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          dir={isAr ? "rtl" : "ltr"}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isImporting) setIsImportOpen(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-amber-300/25 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(245,158,11,0.18)]">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-amber-300">
                  Bulk Leads Import
                </p>
                <h3 className="mt-2 text-2xl font-black text-white">
                  {t("استيراد ليدز من ملف Excel", "Import leads from Excel")}
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  {t(
                    "ارفع شيت فيه أعمدة زي: الاسم · الرقم · المدينة · المصدر · الحالة · ملاحظات",
                    "Upload a sheet with columns like: Name · Phone · City · Source · Status · Notes",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isImporting && setIsImportOpen(false)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void downloadTemplate()}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/[0.08]"
              >
                <Download className="h-4 w-4" />
                {t("تحميل قالب جاهز", "Download template")}
              </button>
            </div>

            <label className="text-sm font-bold text-slate-200">
              {t("الأجنت المسؤول عن الليدز", "Agent responsible for the leads")}
              <select
                value={importAgent}
                onChange={(event) => setImportAgent(event.target.value)}
                disabled={isImporting}
                className="mt-2 w-full rounded-2xl border border-amber-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-amber-300/60"
              >
                {LEAD_ASSIGN_AGENTS.map((agent) => (
                  <option key={agent.username} value={agent.username}>
                    {agent.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-amber-300/30 bg-amber-500/[0.05] px-4 py-8 text-center transition hover:bg-amber-500/[0.1]">
              <Upload className="h-7 w-7 text-amber-200" />
              <span className="text-sm font-bold text-amber-100">
                {importFileName || t("اختر ملف Excel (.xlsx / .xls / .csv)", "Choose an Excel file (.xlsx / .xls / .csv)")}
              </span>
              <span className="text-xs text-slate-400">{t("اضغط هنا لاختيار الملف", "Click here to choose the file")}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                disabled={isImporting}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void parseImportFile(file);
                  event.target.value = "";
                }}
              />
            </label>

            {isParsing && (
              <p className="mt-4 inline-flex items-center gap-2 text-sm text-amber-200">
                <Loader2 className="h-4 w-4 animate-spin" /> {t("جارٍ قراءة الملف...", "Reading the file...")}
              </p>
            )}

            {importError && (
              <div className="mt-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-100">
                {importError}
              </div>
            )}

            {importRows.length > 0 && !importResult && (
              <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <p className="text-sm font-black text-white">
                  {isAr
                    ? `تم العثور على ${importRows.length} صف — معاينة أول ${Math.min(5, importRows.length)}:`
                    : `Found ${importRows.length} rows — preview of first ${Math.min(5, importRows.length)}:`}
                </p>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full min-w-[420px] text-start text-xs">
                    <thead className="text-slate-400">
                      <tr>
                        {Object.keys(importRows[0]).slice(0, 6).map((key) => (
                          <th key={key} className="px-2 py-1 font-bold">{key}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {importRows.slice(0, 5).map((row, index) => (
                        <tr key={index} className="border-t border-white/10 text-slate-200">
                          {Object.keys(importRows[0]).slice(0, 6).map((key) => (
                            <td key={key} className="px-2 py-1">{String(row[key] ?? "")}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {importResult && (
              <div className="mt-4 rounded-2xl border border-emerald-300/25 bg-emerald-500/10 p-4 text-sm text-emerald-100">
                <p className="font-black">{t("تمّت العملية ✅", "Done ✅")}</p>
                <p className="mt-1">
                  {isAr ? (
                    <>
                      تم إضافة <b>{importResult.created}</b> ليد · تم تخطي{" "}
                      <b>{importResult.skipped}</b> (صفوف فاضية) · فشل <b>{importResult.failed}</b> ·
                      الإجمالي {importResult.total}
                    </>
                  ) : (
                    <>
                      Added <b>{importResult.created}</b> leads · skipped{" "}
                      <b>{importResult.skipped}</b> (empty rows) · failed <b>{importResult.failed}</b> ·
                      total {importResult.total}
                    </>
                  )}
                </p>
                {importResult.errors && importResult.errors.length > 0 && (
                  <ul className="mt-2 list-disc space-y-1 pe-5 text-xs text-rose-200">
                    {importResult.errors.map((err, index) => (
                      <li key={index}>
                        {t("صف", "Row")} {err.row}: {err.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="mt-6 flex gap-3">
              {!importResult ? (
                <button
                  type="button"
                  onClick={() => void submitImport()}
                  disabled={!importRows.length || isImporting || isParsing}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-amber-300/35 bg-amber-500/15 px-5 py-3 font-black text-amber-100 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> {t("جارٍ الاستيراد...", "Importing...")}
                    </>
                  ) : (
                    <>
                      <FileSpreadsheet className="h-4 w-4" />{" "}
                      {isAr
                        ? `استيراد ${importRows.length || ""} ليد إلى الـ CRM`
                        : `Import ${importRows.length || ""} leads into the CRM`}
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsImportOpen(false)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-black text-emerald-100 transition hover:bg-emerald-500/25"
                >
                  <CheckCircle2 className="h-4 w-4" /> {t("تم", "Done")}
                </button>
              )}
            </div>
          </div>
        </motion.div>
      )}

      {isUserCreateOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          dir={isAr ? "rtl" : "ltr"}
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isCreatingUser) setIsUserCreateOpen(false);
          }}
        >
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-lg rounded-3xl border border-sky-300/20 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(56,189,248,0.18)]"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-sky-300">New CRM User</p>
                <h3 className="mt-2 text-2xl font-black text-white">
                  {t("إنشاء مستخدم SuiteCRM", "Create SuiteCRM user")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !isCreatingUser && setIsUserCreateOpen(false)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {newUserId ? (
              <div className="rounded-2xl border border-emerald-300/25 bg-emerald-500/10 p-4 text-sm text-emerald-100">
                <p className="font-black">{t("تم إنشاء اليوزر ✅", "User created ✅")}</p>
                <p className="mt-2">
                  {t(
                    "انسخ الـ User ID والصقه في صفحة إدارة الأجنتس لربطه بأجنت:",
                    "Copy the User ID and paste it in the Agents page to link it to an agent:",
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => copyUserId(newUserId)}
                  className="mt-2 inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.06] px-3 py-1.5 font-mono text-xs text-sky-100"
                  dir="ltr"
                >
                  {copiedId === newUserId ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : null}
                  {newUserId}
                </button>
                <button
                  type="button"
                  onClick={() => setIsUserCreateOpen(false)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-emerald-300/35 bg-emerald-500/15 px-5 py-3 font-black text-emerald-100 transition hover:bg-emerald-500/25"
                >
                  <CheckCircle2 className="h-4 w-4" /> {t("تم", "Done")}
                </button>
              </div>
            ) : (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="text-sm font-bold text-slate-200 sm:col-span-2">
                    {t("اسم المستخدم (user_name) *", "Username (user_name) *")}
                    <input
                      value={userForm.userName}
                      onChange={(e) => setUserForm((f) => ({ ...f, userName: e.target.value }))}
                      placeholder="noura.raafat"
                      dir="ltr"
                      className="mt-2 w-full rounded-2xl border border-sky-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-sky-300/60"
                    />
                  </label>
                  <label className="text-sm font-bold text-slate-200">
                    {t("الاسم الأول", "First name")}
                    <input
                      value={userForm.firstName}
                      onChange={(e) => setUserForm((f) => ({ ...f, firstName: e.target.value }))}
                      placeholder="Noura"
                      className="mt-2 w-full rounded-2xl border border-sky-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-sky-300/60"
                    />
                  </label>
                  <label className="text-sm font-bold text-slate-200">
                    {t("الاسم الأخير", "Last name")}
                    <input
                      value={userForm.lastName}
                      onChange={(e) => setUserForm((f) => ({ ...f, lastName: e.target.value }))}
                      placeholder="Raafat"
                      className="mt-2 w-full rounded-2xl border border-sky-300/20 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-sky-300/60"
                    />
                  </label>
                </div>

                <label className="mt-4 flex items-center gap-2 text-sm font-bold text-slate-200">
                  <input
                    type="checkbox"
                    checked={userForm.isAdmin}
                    onChange={(e) => setUserForm((f) => ({ ...f, isAdmin: e.target.checked }))}
                    className="h-4 w-4"
                  />
                  {t("مستخدم أدمن (is_admin)", "Admin user (is_admin)")}
                </label>

                {userCreateError && (
                  <div className="mt-4 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-100">
                    {userCreateError}
                  </div>
                )}

                <p className="mt-3 text-xs text-slate-500">
                  {t(
                    "ملاحظة: يُنشأ اليوزر في SuiteCRM ويمكن إسناد السجلات له فوراً. كلمة مرور الدخول تُضبط من داخل SuiteCRM (Admin ← User Management).",
                    "Note: the user is created in SuiteCRM and can be assigned records immediately. The login password is set from within SuiteCRM (Admin → User Management).",
                  )}
                </p>

                <button
                  type="submit"
                  disabled={isCreatingUser || !userForm.userName.trim()}
                  className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-sky-300/35 bg-sky-500/15 px-5 py-3 font-black text-sky-100 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isCreatingUser ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> {t("جارٍ الإنشاء...", "Creating...")}
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" /> {t("إنشاء اليوزر في SuiteCRM", "Create user in SuiteCRM")}
                    </>
                  )}
                </button>
              </>
            )}
          </form>
        </motion.div>
      )}

      {deleteTarget && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          dir={isAr ? "rtl" : "ltr"}
          className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/70 p-4 backdrop-blur-xl"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeleting) setDeleteTarget(null);
          }}
        >
          <div className="w-full max-w-md rounded-3xl border border-rose-300/25 bg-slate-950/95 p-6 shadow-[0_0_80px_rgba(244,63,94,0.18)]">
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-rose-300">Delete — Admin password</p>
                <h3 className="mt-2 text-xl font-black text-white">
                  {t("تأكيد الحذف بباسورد الأدمن", "Confirm delete with admin password")}
                </h3>
                <p className="mt-1 text-sm text-slate-400">
                  {isAr
                    ? `حذف "${getDisplayName(deleteTarget)}" نهائياً — اكتب باسورد المسح المسجّل للأدمن.`
                    : `Permanently delete "${getDisplayName(deleteTarget)}" — enter the admin delete password.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !isDeleting && setDeleteTarget(null)}
                className="rounded-xl border border-white/10 bg-white/[0.04] p-2 text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <input
              type="password"
              autoFocus
              value={deletePassword}
              onChange={(e) => {
                setDeletePassword(e.target.value);
                if (deleteError) setDeleteError("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void confirmDelete();
              }}
              placeholder={t("باسورد المسح", "Delete password")}
              className="w-full rounded-2xl border border-rose-300/25 bg-slate-950/80 px-4 py-3 text-slate-100 outline-none transition focus:border-rose-300/60"
            />

            {deleteError && (
              <div className="mt-3 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-100">
                {deleteError}
              </div>
            )}

            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={() => void confirmDelete()}
                disabled={isDeleting || !deletePassword.trim()}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-rose-300/35 bg-rose-500/20 px-5 py-3 font-black text-rose-100 transition hover:bg-rose-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> {t("جارٍ الحذف...", "Deleting...")}
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" /> {t("حذف نهائي", "Delete permanently")}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-3 font-bold text-slate-300 transition hover:bg-white/[0.08] disabled:opacity-40"
              >
                {t("إلغاء", "Cancel")}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </div>
  );
}
