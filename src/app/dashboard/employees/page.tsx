"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { Loader2, Pencil, Plus, Trash2, Users2, Download, UploadCloud, FileSpreadsheet, CheckCircle2, X, Search } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { logAdminActivity } from "@/lib/admin-activity-client";
import { verifyAdminGate } from "@/lib/admin-gate";
import { useLanguage } from "@/context/LanguageContext";
import * as XLSX from 'xlsx';

type Department = {
  id: number;
  name: string;
};

type ContactRow = {
  type: string;
  value: string;
};

type Employee = {
  id: number;
  employee_code: string | null;
  full_name: string;
  job_title: string | null;
  department_id: number | null;
  emails: Array<{ type: string; value: string }>;
  phones: Array<{ type: string; value: string }>;
  whatsapps: Array<{ type: string; value: string }>;
  username?: string | null;
};

type EmployeeBaseForm = {
  employee_code: string;
  full_name: string;
  job_title: string;
  department_id: string;
};

type Toast = {
  type: "success" | "error";
  message: string;
} | null;

type DynamicRowsProps = {
  addLabel: string;
  defaultType: string;
  inputPlaceholder: string;
  rows: ContactRow[];
  sectionTitle: string;
  setRows: React.Dispatch<React.SetStateAction<ContactRow[]>>;
  typeOptions: { label: string; value: string }[];
};

const initialBaseForm: EmployeeBaseForm = {
  employee_code: "",
  full_name: "",
  job_title: "",
  department_id: "",
};

const initialEmails: ContactRow[] = [{ type: "company", value: "" }];
const initialPhones: ContactRow[] = [{ type: "eg", value: "" }];
const initialWhatsapps: ContactRow[] = [{ type: "eg", value: "" }];

const emailTypeOptions = [
  { value: "company", label: "بريد الشركة الرسمى" },
  { value: "gmail", label: "بريد جي ميل الشخصى" },
];

const phoneTypeOptions = [
  { value: "eg", label: "رقم مصرى 🇪🇬" },
  { value: "sa", label: "رقم سعودى 🇸🇦" },
];

const whatsappTypeOptions = [
  { value: "eg", label: "واتساب مصرى 🇪🇬" },
  { value: "sa", label: "واتساب سعودى 🇸🇦" },
  { value: "ae", label: "واتساب إماراتى 🇦🇪" },
];

const emailTypeLabels: Record<string, string> = {
  company: "شركة",
  gmail: "شخصي",
};

const phoneTypeLabels: Record<string, string> = {
  eg: "🇪🇬 مصري",
  sa: "🇸🇦 سعودي",
};

const whatsappTypeLabels: Record<string, string> = {
  eg: "مصرى",
  sa: "سعودى",
  ae: "إماراتى",
};

const inputClass =
  "cyber-input w-full rounded-xl px-3 py-2 text-sm text-right";

function normalizeRows(rows: ContactRow[], fallback: ContactRow[]) {
  const cleaned = rows
    .map((row) => ({ type: row.type, value: row.value.trim() }))
    .filter((row) => row.value);

  return cleaned.length > 0 ? cleaned : fallback;
}

function safeRows(value: unknown, fallback: ContactRow[]) {
  if (!Array.isArray(value)) return fallback;

  const rows = value
    .filter((row) => row && typeof row === "object")
    .map((row) => {
      const typedRow = row as Partial<ContactRow>;
      return {
        type: String(typedRow.type ?? fallback[0].type),
        value: String(typedRow.value ?? ""),
      };
    });

  return rows.length > 0 ? rows : fallback;
}

function getCompanyEmailValue(rows: ContactRow[]) {
  return rows.find((row) => row.type === "company")?.value ?? rows[0]?.value ?? "";
}

function extractMegatrustUsername(emailValues: string[]) {
  for (const emailValue of emailValues) {
    const match = emailValue.match(/megatrust[\W_]*(\d+)/i);
    if (match?.[1]) {
      return `m_${match[1]}`;
    }
  }

  return "";
}

function slugFromEmployeeName(fullName: string) {
  const ascii = fullName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 10);

  if (ascii) return ascii;

  let hash = 0;
  for (let i = 0; i < fullName.length; i += 1) {
    hash = (hash * 31 + fullName.charCodeAt(i)) >>> 0;
  }
  return `u${String(hash % 100000).padStart(5, "0")}`;
}

function ensureUniqueUsername(candidate: string, taken: Set<string>) {
  const base = candidate.trim().toLowerCase().replace(/\s+/g, "_") || "m_user";
  if (!taken.has(base)) return base;

  for (let attempt = 2; attempt < 5000; attempt += 1) {
    const next = `${base}_${attempt}`;
    if (!taken.has(next)) return next;
  }

  return `${base}_${Date.now()}`;
}

function generateEmployeeCredentials({
  emailCompany,
  emailRows = [],
  employeeCode,
  fullName,
  sequence = 0,
  takenUsernames,
}: {
  emailCompany?: string;
  emailRows?: ContactRow[];
  employeeCode?: string | null;
  fullName: string;
  phones?: ContactRow[];
  sequence?: number;
  takenUsernames?: Set<string>;
}) {
  const taken = takenUsernames ?? new Set<string>();
  const emailValues = [
    emailCompany ?? "",
    ...emailRows.map((row) => row.value),
  ].filter(Boolean);
  const megatrustUsername = extractMegatrustUsername(emailValues);
  if (megatrustUsername) {
    return {
      username: ensureUniqueUsername(megatrustUsername, taken),
      password: "megatrust2026",
    };
  }

  const codeDigits = String(employeeCode || "").replace(/\D/g, "");
  if (codeDigits) {
    return {
      username: ensureUniqueUsername(`m_${codeDigits}`, taken),
      password: "megatrust2026",
    };
  }

  const prefix = (emailValues[0] ?? "").split("@")[0].toLowerCase();
  const emailDigits = prefix.match(/\d+/)?.[0] || "";
  const nameSlug = slugFromEmployeeName(fullName);
  const uniqueSuffix =
    emailDigits ||
    `${String(Date.now()).slice(-5)}${String(sequence % 100).padStart(2, "0")}`;
  const generatedUsername = `${nameSlug}_${uniqueSuffix}`.slice(0, 40);

  return {
    username: ensureUniqueUsername(generatedUsername, taken),
    password: "megatrust2026",
  };
}

function formatEmployeeSaveError(error: { message?: string; code?: string; details?: string }) {
  const message = String(error.message || "");
  const details = String(error.details || "");
  const combined = `${message} ${details}`.toLowerCase();

  if (
    error.code === "23505" ||
    combined.includes("duplicate") ||
    combined.includes("unique") ||
    combined.includes("conflict")
  ) {
    if (combined.includes("employee_code")) {
      return "كود الموظف مستخدم بالفعل. غيّر كود الموظف ثم أعد الحفظ.";
    }
    if (combined.includes("username")) {
      return "اسم المستخدم مكرر في النظام. أعد المحاولة مرة أخرى.";
    }
    return `تعذر الحفظ بسبب تكرار بيانات (409): ${error.message || details || "قيمة مكررة"}`;
  }

  return `تعذر حفظ الموظف: ${error.message || "خطأ غير معروف"}`;
}

function isUniqueConflictError(error: { message?: string; code?: string; details?: string } | null) {
  if (!error) return false;
  const combined = `${error.code || ""} ${error.message || ""} ${error.details || ""}`.toLowerCase();
  return (
    error.code === "23505" ||
    combined.includes("duplicate") ||
    combined.includes("unique") ||
    combined.includes("conflict")
  );
}

function isEmployeeCodeConflict(error: { message?: string; code?: string; details?: string } | null) {
  if (!error) return false;
  const combined = `${error.message || ""} ${error.details || ""}`.toLowerCase();
  return combined.includes("employee_code");
}

function isUsernameConflict(error: { message?: string; code?: string; details?: string } | null) {
  if (!error) return false;
  const combined = `${error.message || ""} ${error.details || ""}`.toLowerCase();
  return combined.includes("username");
}

async function loadTakenEmployeeKeys(excludeId?: number) {
  // Server-side (service role) so the browser no longer reads the employees
  // table with the public anon key. The authenticated route returns the full
  // lists of codes + usernames for the uniqueness pre-check.
  try {
    const url = excludeId
      ? `/api/employees?resource=keys&exclude=${encodeURIComponent(String(excludeId))}`
      : "/api/employees?resource=keys";
    const res = await fetch(url);
    const payload = await res.json().catch(() => null);
    if (!res.ok || !payload?.ok) {
      return {
        codes: new Set<string>(),
        usernames: new Set<string>(),
        error: { message: payload?.error || "load failed" },
      };
    }
    const codes = new Set<string>((payload.codes as string[]) || []);
    const usernames = new Set<string>((payload.usernames as string[]) || []);
    return { codes, usernames, error: null };
  } catch (e) {
    return {
      codes: new Set<string>(),
      usernames: new Set<string>(),
      error: { message: e instanceof Error ? e.message : "load failed" },
    };
  }
}

async function insertEmployeeWithUniqueRetry(payload: {
  employee_code: string | null;
  full_name: string;
  job_title: string | null;
  department_id: number;
  emails: ContactRow[];
  phones: ContactRow[];
  whatsapps: ContactRow[];
  username: string;
  password: string;
}) {
  // Server-side create: the route inserts with the service role, hashes the
  // password with bcrypt in the database (no plaintext column is ever written),
  // and retries the username on a unique conflict. The browser never touches
  // the employees table with the anon key.
  const { password, ...employee } = payload;
  try {
    const res = await fetch("/api/employees", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", employee, password }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      return { error: null, username: String(data.username || payload.username) };
    }
    return {
      error: { message: data?.error || "insert failed", code: data?.conflict },
      username: payload.username,
    };
  } catch (e) {
    return {
      error: { message: e instanceof Error ? e.message : "insert failed" },
      username: payload.username,
    };
  }
}

function DynamicContactRows({
  addLabel,
  defaultType,
  inputPlaceholder,
  rows,
  sectionTitle,
  setRows,
  typeOptions,
}: DynamicRowsProps) {
  const updateRow = (index: number, nextRow: ContactRow) => {
    setRows((prev) => prev.map((row, rowIndex) => (rowIndex === index ? nextRow : row)));
  };

  const removeRow = (index: number) => {
    setRows((prev) => prev.filter((_, rowIndex) => rowIndex !== index));
  };

  return (
    <div className="rounded-3xl border border-white/10 bg-slate-950/35 p-4 backdrop-blur-md shadow-[0_18px_45px_rgba(0,0,0,0.22)] sm:col-span-2">
      <div className="mb-4 inline-flex rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
        {sectionTitle}
      </div>

      <div className="space-y-3">
        {rows.map((row, index) => (
          <motion.div
            key={`${sectionTitle}-${index}`}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="grid gap-3 rounded-2xl border border-white/10 bg-slate-900/45 p-3 backdrop-blur-md md:grid-cols-[220px_1fr_auto]"
          >
            <select
              value={row.type}
              onChange={(event) =>
                updateRow(index, { ...row, type: event.target.value })
              }
              className={inputClass}
            >
              {typeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <input
              value={row.value}
              onChange={(event) =>
                updateRow(index, { ...row, value: event.target.value })
              }
              className={inputClass}
              placeholder={inputPlaceholder}
            />

            {rows.length > 1 && (
              <button
                type="button"
                onClick={() => removeRow(index)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-400/35 bg-red-500/10 text-red-200 transition hover:bg-red-500/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </motion.div>
        ))}
      </div>

      <button
        type="button"
        onClick={() => setRows((prev) => [...prev, { type: defaultType, value: "" }])}
        className="mt-4 rounded-xl border border-cyan-300/35 bg-cyan-500/10 px-4 py-2 text-sm text-cyan-100 shadow-[0_0_18px_rgba(34,211,238,0.18)] transition hover:-translate-y-0.5 hover:bg-cyan-500/20"
      >
        <span className="inline-flex items-center gap-2">
          <Plus className="h-4 w-4" />
          {addLabel}
        </span>
      </button>
    </div>
  );
}

export default function EmployeesPage() {
  const { t, language } = useLanguage();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState<EmployeeBaseForm>(initialBaseForm);
  const [editData, setEditData] = useState<EmployeeBaseForm>(initialBaseForm);
  const [emails, setEmails] = useState<ContactRow[]>(initialEmails);
  const [phones, setPhones] = useState<ContactRow[]>(initialPhones);
  const [whatsapps, setWhatsapps] = useState<ContactRow[]>(initialWhatsapps);
  const [editEmails, setEditEmails] = useState<ContactRow[]>(initialEmails);
  const [editPhones, setEditPhones] = useState<ContactRow[]>(initialPhones);
  const [editWhatsapps, setEditWhatsapps] = useState<ContactRow[]>(initialWhatsapps);
  const [editingEmployeeId, setEditingEmployeeId] = useState<number | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [isModalPortalReady, setIsModalPortalReady] = useState(false);
  const [employeeSearchTerm, setEmployeeSearchTerm] = useState("");
  const [currentUserRole, setCurrentUserRole] = useState<string | null>(null);
  const isAdminUser = currentUserRole === "admin";

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    setIsModalPortalReady(true);
    setCurrentUserRole(window.localStorage.getItem("user_role"));
  }, []);

  // Handle Excel Upload
  const handleExcelUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Validate file type
    const validTypes = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-excel',
      'text/csv',
    ];
    
    if (!validTypes.includes(file.type) && !file.name.match(/\.(xlsx|xls|csv)$/i)) {
      showToast('error', language === 'ar' ? 'يرجى اختيار ملف Excel أو CSV صحيح' : 'Please select a valid Excel or CSV file');
      return;
    }

    setIsUploading(true);

    try {
      const reader = new FileReader();
      
      reader.onload = async (e) => {
        try {
          const data = e.target?.result;
          const workbook = XLSX.read(data, { type: 'binary' });
          const sheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[sheetName];
          const jsonData = XLSX.utils.sheet_to_json(worksheet) as any[];

          if (jsonData.length === 0) {
            showToast('error', language === 'ar' ? 'الملف فارغ، لا توجد بيانات للاستيراد' : 'File is empty, no data to import');
            setIsUploading(false);
            return;
          }

          // Transform flat Excel structure to Supabase JSONB schema
          const uploadTakenUsernames = new Set(
            employees
              .map((employee) => String(employee.username || "").trim().toLowerCase())
              .filter(Boolean),
          );

          const parsedEmployees = jsonData.map((row, index) => {
            // Build emails array
            const emails: ContactRow[] = [];
            if (row.email_company?.trim()) {
              emails.push({ type: 'company', value: row.email_company.trim() });
            }
            if (row.email_personal?.trim()) {
              emails.push({ type: 'gmail', value: row.email_personal.trim() });
            }

            // Build phones array
            const phones: ContactRow[] = [];
            if (row.phone_eg?.trim()) {
              phones.push({ type: 'eg', value: row.phone_eg.trim() });
            }
            if (row.phone_sa?.trim()) {
              phones.push({ type: 'sa', value: row.phone_sa.trim() });
            }

            // Build whatsapps array
            const whatsapps: ContactRow[] = [];
            if (row.whatsapp_sa?.trim()) {
              whatsapps.push({ type: 'sa', value: row.whatsapp_sa.trim() });
            }
            if (row.whatsapp_ae?.trim()) {
              whatsapps.push({ type: 'ae', value: row.whatsapp_ae.trim() });
            }

            const fullName = row.full_name?.trim() || '';
            const employeeCode =
              row.employee_code?.toString().trim() ||
              row.EmployeeCode?.toString().trim() ||
              row["Employee Code"]?.toString().trim() ||
              row["كود الموظف"]?.toString().trim() ||
              null;
            const credentials = generateEmployeeCredentials({
              emailCompany: row.email_company?.trim(),
              emailRows: emails,
              employeeCode,
              fullName,
              phones,
              sequence: index,
              takenUsernames: uploadTakenUsernames,
            });
            uploadTakenUsernames.add(credentials.username);

            return {
              employee_code: employeeCode,
              full_name: fullName,
              job_title: row.job_title?.trim() || null,
              department_id: row.department_id ? Number(row.department_id) : null,
              emails: emails.length > 0 ? emails : [],
              phones: phones.length > 0 ? phones : [],
              whatsapps: whatsapps.length > 0 ? whatsapps : [],
              username: credentials.username,
              password: credentials.password,
            };
          }).filter(emp => emp.full_name); // Filter out empty rows

          if (parsedEmployees.length === 0) {
            showToast('error', language === 'ar' ? 'لم يتم العثور على بيانات صحيحة في الملف' : 'No valid data found in file');
            setIsUploading(false);
            return;
          }

          // Bulk insert via the authenticated API (service role + bcrypt hashing).
          let count = parsedEmployees.length;
          let bulkError: { message?: string } | null = null;
          try {
            const res = await fetch('/api/employees', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'bulk-create', rows: parsedEmployees }),
            });
            const data = await res.json().catch(() => null);
            if (res.ok && data?.ok) {
              count = Number(data.count) || parsedEmployees.length;
            } else {
              bulkError = { message: data?.error || 'Upload failed' };
            }
          } catch (e) {
            bulkError = { message: e instanceof Error ? e.message : 'Upload failed' };
          }

          setIsUploading(false);

          if (bulkError) {
            console.error('Bulk insert error:', bulkError);
            showToast(
              'error',
              language === 'ar'
                ? formatEmployeeSaveError(bulkError)
                : `Upload failed: ${bulkError.message}`,
            );
            return;
          }

          // Success!
          showToast('success', language === 'ar' ? `🟢 تم رفع عدد ${count} موظف بنجاح!` : `🟢 Successfully uploaded ${count} employees!`);
          void logAdminActivity({
            action_type: "bulk_upload",
            entity_type: "employee",
            entity_label: `${count} employees`,
            summary_ar: `رفع Excel: إضافة ${count} موظف`,
            summary_en: `Excel upload: added ${count} employees`,
            metadata: { count },
          });
          setShowUploadModal(false);
          void fetchEmployees(false);

          // Reset file input
          if (fileInputRef.current) {
            fileInputRef.current.value = '';
          }
        } catch (parseError) {
          console.error('Parse error:', parseError);
          showToast('error', language === 'ar' ? 'خطأ في قراءة الملف، تأكد من صحة التنسيق' : 'Error reading file, check format');
          setIsUploading(false);
        }
      };

      reader.onerror = () => {
        showToast('error', language === 'ar' ? 'فشل قراءة الملف' : 'Failed to read file');
        setIsUploading(false);
      };

      reader.readAsBinaryString(file);
    } catch (error) {
      console.error('Upload error:', error);
      showToast('error', language === 'ar' ? 'حدث خطأ أثناء الرفع' : 'An error occurred during upload');
      setIsUploading(false);
    }
  };

  const resetAddForm = () => {
    setFormData(initialBaseForm);
    setEmails(initialEmails);
    setPhones(initialPhones);
    setWhatsapps(initialWhatsapps);
  };

  const closeEmployeeModal = () => {
    setShowAddModal(false);
    setShowEditModal(false);
    setEditingEmployeeId(null);
    setIsSubmitting(false);
  };

  const openAddModal = () => {
    resetAddForm();
    setShowEditModal(false);
    setEditingEmployeeId(null);
    setShowAddModal(true);
  };

  const fetchDepartments = async () => {
    try {
      const res = await fetch("/api/departments");
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok) {
        showToast("error", "فشل تحميل الإدارات.");
        return;
      }
      setDepartments(payload.departments ?? []);
    } catch {
      showToast("error", "فشل تحميل الإدارات.");
    }
  };

  const fetchEmployees = async (showLoader = true) => {
    if (showLoader) setIsLoading(true);

    try {
      const res = await fetch("/api/employees?resource=full");
      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.ok) {
        showToast("error", "فشل تحميل الموظفين.");
      } else {
        setEmployees((payload.employees as Employee[]) ?? []);
      }
    } catch {
      showToast("error", "فشل تحميل الموظفين.");
    }

    if (showLoader) setIsLoading(false);
  };

  useEffect(() => {
    void Promise.all([fetchDepartments(), fetchEmployees()]);
  }, []);

  const resolvedEmployees = useMemo(
    () =>
      employees.map((employee) => {
        return {
          ...employee,
          departmentName:
            departments.find((department) => department.id === employee.department_id)
              ?.name ?? "غير محدد",
          firstEmail: employee.emails?.[0]?.value || "لا يوجد بريد",
          firstPhone: employee.phones?.[0]?.value || "لا يوجد هاتف",
        };
      }),
    [departments, employees]
  );

  const filteredEmployees = useMemo(() => {
    const searchValue = employeeSearchTerm.trim().toLowerCase();
    if (!searchValue) return resolvedEmployees;

    return resolvedEmployees.filter((employee) =>
      employee.full_name.toLowerCase().includes(searchValue),
    );
  }, [employeeSearchTerm, resolvedEmployees]);

  const handleAddEmployee = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!formData.full_name.trim() || !formData.department_id) {
      showToast("error", "يرجى إدخال اسم الموظف واختيار الإدارة.");
      return;
    }

    setIsSubmitting(true);
    const normalizedEmails = normalizeRows(emails, []);
    const normalizedPhones = normalizeRows(phones, []);
    const normalizedWhatsapps = normalizeRows(whatsapps, []);
    const employeeCode = formData.employee_code.trim() || null;

    const taken = await loadTakenEmployeeKeys();
    if (taken.error) {
      setIsSubmitting(false);
      showToast("error", `تعذر التحقق من الموظفين الحاليين: ${taken.error.message}`);
      return;
    }

    if (employeeCode && taken.codes.has(employeeCode.toLowerCase())) {
      setIsSubmitting(false);
      showToast(
        "error",
        `كود الموظف "${employeeCode}" مستخدم بالفعل. غيّر الكود ثم أعد الحفظ.`,
      );
      return;
    }

    const credentials = generateEmployeeCredentials({
      emailCompany: getCompanyEmailValue(normalizedEmails),
      emailRows: normalizedEmails,
      employeeCode,
      fullName: formData.full_name.trim(),
      phones: normalizedPhones,
      takenUsernames: taken.usernames,
    });

    const { error } = await insertEmployeeWithUniqueRetry({
      employee_code: employeeCode,
      full_name: formData.full_name.trim(),
      job_title: formData.job_title.trim() || null,
      department_id: Number(formData.department_id),
      emails: normalizedEmails,
      phones: normalizedPhones,
      whatsapps: normalizedWhatsapps,
      username: credentials.username,
      password: credentials.password,
    });
    setIsSubmitting(false);

    if (error) {
      showToast("error", formatEmployeeSaveError(error));
      return;
    }

    const addedName = formData.full_name.trim();
    const addedTitle = formData.job_title.trim();
    const addedCode = employeeCode;
    const addedDepartmentId = Number(formData.department_id);

    resetAddForm();
    setShowAddModal(false);
    showToast("success", "تمت إضافة الموظف بنجاح.");
    void logAdminActivity({
      action_type: "create",
      entity_type: "employee",
      entity_label: addedName,
      summary_ar: `إضافة موظف: ${addedName}${addedTitle ? ` — ${addedTitle}` : ""}`,
      summary_en: `Added employee: ${addedName}${addedTitle ? ` — ${addedTitle}` : ""}`,
      metadata: {
        employee_code: addedCode,
        department_id: addedDepartmentId,
      },
    });
    void fetchEmployees(false);
  };

  const openEditModal = (employee: Employee) => {
    setShowAddModal(false);
    setEditingEmployeeId(employee.id);
    setEditData({
      employee_code: employee.employee_code ?? "",
      full_name: employee.full_name ?? "",
      job_title: employee.job_title ?? "",
      department_id: employee.department_id ? String(employee.department_id) : "",
    });
    setEditEmails(
      safeRows(employee.emails, initialEmails)
    );
    setEditPhones(safeRows(employee.phones, initialPhones));
    setEditWhatsapps(safeRows(employee.whatsapps, initialWhatsapps));
    setShowEditModal(true);
  };

  const handleUpdateEmployee = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!editingEmployeeId) return;
    if (!editData.full_name.trim() || !editData.department_id) {
      showToast("error", "يرجى إدخال اسم الموظف واختيار الإدارة.");
      return;
    }

    setIsSubmitting(true);
    const normalizedEditEmails = normalizeRows(editEmails, []);
    const normalizedEditPhones = normalizeRows(editPhones, []);
    const normalizedEditWhatsapps = normalizeRows(editWhatsapps, []);
    const employeeCode = editData.employee_code.trim() || null;
    const existingEmployee = employees.find((item) => item.id === editingEmployeeId);
    const existingUsername = String(existingEmployee?.username || "").trim();

    const taken = await loadTakenEmployeeKeys(editingEmployeeId);
    if (taken.error) {
      setIsSubmitting(false);
      showToast("error", `تعذر التحقق من الموظفين الحاليين: ${taken.error.message}`);
      return;
    }

    if (employeeCode && taken.codes.has(employeeCode.toLowerCase())) {
      setIsSubmitting(false);
      showToast(
        "error",
        `كود الموظف "${employeeCode}" مستخدم بالفعل. غيّر الكود ثم أعد الحفظ.`,
      );
      return;
    }

    // Keep existing login username when present; only generate if missing.
    const credentials = existingUsername
      ? { username: existingUsername, password: undefined as string | undefined }
      : generateEmployeeCredentials({
          emailCompany: getCompanyEmailValue(normalizedEditEmails),
          emailRows: normalizedEditEmails,
          employeeCode,
          fullName: editData.full_name.trim(),
          phones: normalizedEditPhones,
          takenUsernames: taken.usernames,
        });

    const patch: Record<string, unknown> = {
      employee_code: employeeCode,
      full_name: editData.full_name.trim(),
      job_title: editData.job_title.trim() || null,
      department_id: Number(editData.department_id),
      emails: normalizedEditEmails,
      phones: normalizedEditPhones,
      whatsapps: normalizedEditWhatsapps,
      username: credentials.username,
    };

    // Server-side update (service role). A changed password is hashed with
    // bcrypt in the database; the browser never writes the employees table.
    let error: { message?: string } | null = null;
    try {
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update",
          id: editingEmployeeId,
          patch,
          password: credentials.password || undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) error = { message: data?.error || "update failed" };
    } catch (e) {
      error = { message: e instanceof Error ? e.message : "update failed" };
    }
    setIsSubmitting(false);

    if (error) {
      showToast("error", formatEmployeeSaveError(error));
      return;
    }

    const updatedName = editData.full_name.trim();
    const updatedCode = editData.employee_code.trim() || null;
    const updatedId = editingEmployeeId;

    setShowEditModal(false);
    setEditingEmployeeId(null);
    showToast("success", "تم تعديل بيانات الموظف بنجاح.");
    void logAdminActivity({
      action_type: "update",
      entity_type: "employee",
      entity_label: updatedName,
      summary_ar: `تعديل موظف: ${updatedName}`,
      summary_en: `Updated employee: ${updatedName}`,
      metadata: {
        employee_id: updatedId,
        employee_code: updatedCode,
      },
    });
    void fetchEmployees(false);
  };

  const handleDeleteEmployee = async (id: number) => {
    if (!isAdminUser) {
      showToast(
        "error",
        language === "ar"
          ? "حذف الموظفين متاح للأدمن فقط."
          : "Only admin can delete employees."
      );
      return;
    }

    const adminPassword = window.prompt(
      language === "ar"
        ? "أدخل باسورد الأدمن لحذف هذا الموظف"
        : "Enter admin password to delete this employee"
    );

    if (!(await verifyAdminGate(adminPassword))) {
      showToast(
        "error",
        language === "ar"
          ? "باسورد الأدمن غير صحيح. لم يتم حذف الموظف."
          : "Invalid admin password. Employee was not deleted."
      );
      return;
    }

    const confirmed = window.confirm(
      language === "ar"
        ? "هل تريد حذف هذا الموظف نهائياً؟"
        : "Do you want to permanently delete this employee?"
    );
    if (!confirmed) return;

    let deleteFailed = false;
    try {
      const res = await fetch("/api/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id }),
      });
      const data = await res.json().catch(() => null);
      deleteFailed = !res.ok || !data?.ok;
    } catch {
      deleteFailed = true;
    }
    if (deleteFailed) {
      showToast(
        "error",
        language === "ar" ? "تعذر حذف الموظف." : "Unable to delete employee."
      );
      return;
    }

    showToast(
      "success",
      language === "ar" ? "تم حذف الموظف." : "Employee deleted."
    );
    void fetchEmployees(false);
  };

  const renderBaseFields = (
    data: EmployeeBaseForm,
    setData: React.Dispatch<React.SetStateAction<EmployeeBaseForm>>
  ) => (
    <>
      <label className="text-sm text-slate-200">
        {language === "ar" ? "كود الموظف (يجب أن يكون فريداً)" : "Employee Code (must be unique)"}
        <input
          value={data.employee_code}
          onChange={(event) =>
            setData((prev) => ({ ...prev, employee_code: event.target.value }))
          }
          className={`${inputClass} mt-1`}
          placeholder={language === "ar" ? "مثال: 580 (لا تكرر كود موجود)" : "Example: 580 (do not reuse existing codes)"}
        />
      </label>

      <label className="text-sm text-slate-200 sm:col-span-2">
        {t.fullName}
        <input
          value={data.full_name}
          onChange={(event) =>
            setData((prev) => ({ ...prev, full_name: event.target.value }))
          }
          className={`${inputClass} mt-1`}
          placeholder="اسم الموظف"
        />
      </label>

      <label className="text-sm text-slate-200">
        {t.jobTitle}
        <input
          value={data.job_title}
          onChange={(event) =>
            setData((prev) => ({ ...prev, job_title: event.target.value }))
          }
          className={`${inputClass} mt-1`}
          placeholder="مثال: IT Support Engineer"
        />
      </label>

      <label className="text-sm text-slate-200">
        {t.department}
        <select
          value={data.department_id}
          onChange={(event) =>
            setData((prev) => ({ ...prev, department_id: event.target.value }))
          }
          className={`${inputClass} mt-1`}
        >
          <option value="">{t.selectDepartment}</option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </label>
    </>
  );

  const renderEmployeeModal = (mode: "add" | "edit") => {
    const isEdit = mode === "edit";
    const data = isEdit ? editData : formData;
    const setData = isEdit ? setEditData : setFormData;

    const modalContent = (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto bg-slate-950/75 p-4 py-6 backdrop-blur-md"
      >
        <motion.form
          initial={{ y: 20, opacity: 0, scale: 0.97 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 10, opacity: 0 }}
          onSubmit={isEdit ? handleUpdateEmployee : handleAddEmployee}
          className="relative z-[101] my-auto max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-3xl border border-cyan-300/25 bg-slate-950/95 p-6 text-slate-100 shadow-[0_0_70px_rgba(34,211,238,0.22),0_28px_90px_rgba(0,0,0,0.55)] backdrop-blur-2xl"
          dir="rtl"
        >
          <button
            type="button"
            onClick={() => {
              if (isEdit) {
                setShowEditModal(false);
                setEditingEmployeeId(null);
              } else {
                setShowAddModal(false);
              }
            }}
            className="absolute left-4 top-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-slate-900/70 text-slate-300 transition hover:border-red-300/40 hover:bg-red-500/10 hover:text-red-100"
            aria-label={language === "ar" ? "Ø¥ØºÙ„Ø§Ù‚" : "Close"}
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="neon-title text-lg font-semibold text-cyan-100">
            {isEdit ? t.editEmployee : t.addNewEmployee}
          </h3>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            {renderBaseFields(data, setData)}

            <DynamicContactRows
              addLabel="إضافة بريد آخر"
              defaultType="company"
              inputPlaceholder="name@company.com"
              rows={isEdit ? editEmails : emails}
              sectionTitle="قسم البريد الإلكتروني"
              setRows={isEdit ? setEditEmails : setEmails}
              typeOptions={emailTypeOptions}
            />

            <DynamicContactRows
              addLabel="إضافة رقم آخر"
              defaultType="eg"
              inputPlaceholder="01xxxxxxxxx"
              rows={isEdit ? editPhones : phones}
              sectionTitle="قسم أرقام الهاتف"
              setRows={isEdit ? setEditPhones : setPhones}
              typeOptions={phoneTypeOptions}
            />

            <DynamicContactRows
              addLabel="إضافة واتساب آخر"
              defaultType="eg"
              inputPlaceholder="05xxxxxxx"
              rows={isEdit ? editWhatsapps : whatsapps}
              sectionTitle="قسم حسابات الواتساب"
              setRows={isEdit ? setEditWhatsapps : setWhatsapps}
              typeOptions={whatsappTypeOptions}
            />
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (isEdit) {
                  setShowEditModal(false);
                  setEditingEmployeeId(null);
                } else {
                  setShowAddModal(false);
                }
              }}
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
                ) : isEdit ? (
                  <Pencil className="h-4 w-4" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                {isEdit ? t.saveChanges : t.saveEmployee}
              </span>
            </button>
          </div>
        </motion.form>
      </motion.div>
    );

    return isModalPortalReady ? createPortal(modalContent, document.body) : modalContent;
  };

  return (
    <div dir={language === "ar" ? "rtl" : "ltr"}>
      <header className="glass-panel mb-6 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="neon-title text-2xl font-bold tracking-tight">
              {t.employeesPageTitle}
            </h1>
            <p className="mt-1 text-sm text-slate-200/85">
              {t.employeesPageDescription}
            </p>
          </div>
          
          <div className="relative min-w-[260px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-200/75" />
            <input
              type="search"
              value={employeeSearchTerm}
              onChange={(event) => setEmployeeSearchTerm(event.target.value)}
              placeholder={language === "ar" ? "ابحث باسم الموظف..." : "Search employee by name..."}
              className="w-full rounded-2xl border border-cyan-300/25 bg-slate-950/45 py-3 pl-11 pr-4 text-sm font-semibold text-slate-100 outline-none backdrop-blur-xl transition placeholder:text-slate-400 focus:border-cyan-300/60 focus:bg-slate-950/65 focus:shadow-[0_0_26px_rgba(34,211,238,0.16)]"
            />
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Download Template Button - Static File */}
            <a
              href="/employees_template.csv"
              download="employees_template.csv"
              className="group relative inline-flex items-center gap-2 overflow-hidden rounded-xl border border-emerald-300/45 bg-emerald-500/15 px-4 py-2 text-sm text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.24)] transition hover:-translate-y-0.5 hover:bg-emerald-500/25"
            >
              <span className="pointer-events-none absolute inset-0 translate-x-full bg-gradient-to-l from-transparent via-white/10 to-transparent transition duration-500 group-hover:-translate-x-full" />
              <Download className="relative h-4 w-4" />
              <span className="relative">
                {language === 'ar' ? 'تحميل نموذج الإكسيل' : 'Download Template'}
              </span>
            </a>

            {/* Upload Excel Button */}
            <button
              onClick={() => setShowUploadModal(true)}
              className="group relative overflow-hidden rounded-xl border border-violet-300/45 bg-violet-500/15 px-4 py-2 text-sm text-violet-100 shadow-[0_0_20px_rgba(167,139,250,0.24)] transition hover:-translate-y-0.5 hover:bg-violet-500/25"
            >
              <span className="pointer-events-none absolute inset-0 translate-x-full bg-gradient-to-l from-transparent via-white/10 to-transparent transition duration-500 group-hover:-translate-x-full" />
              <span className="relative inline-flex items-center gap-2">
                <UploadCloud className="h-4 w-4" />
                {language === 'ar' ? 'رفع ملف إكسيل' : 'Upload Excel'}
              </span>
            </button>

            {/* Add Employee Button */}
            <button
              type="button"
              onClick={openAddModal}
              className="group relative overflow-hidden rounded-xl border border-cyan-300/45 bg-cyan-500/15 px-4 py-2 text-sm text-cyan-100 shadow-[0_0_20px_rgba(34,211,238,0.24)] transition hover:-translate-y-0.5 hover:bg-cyan-500/25"
            >
              <span className="pointer-events-none absolute inset-0 translate-x-full bg-gradient-to-l from-transparent via-white/10 to-transparent transition duration-500 group-hover:-translate-x-full" />
              <span className="relative inline-flex items-center gap-2">
                <Plus className="h-4 w-4" />
                {t.addEmployee}
              </span>
            </button>
          </div>
        </div>
      </header>

      <div className="glass-panel overflow-hidden rounded-3xl">
        {isLoading ? (
          <div className="flex h-56 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-900/55 text-cyan-200">
                <tr>
                  <th className="px-6 py-4 text-right font-semibold">
                    {language === "ar" ? "كود الموظف" : "Employee Code"}
                  </th>
                  <th className="px-6 py-4 text-right font-semibold">{t.fullName}</th>
                  <th className="px-6 py-4 text-right font-semibold">{t.jobTitle}</th>
                  <th className="px-6 py-4 text-right font-semibold">{t.department}</th>
                  <th className="px-6 py-4 text-right font-semibold">{t.action}</th>
                </tr>
              </thead>
              <tbody>
                {filteredEmployees.map((employee) => (
                  <tr
                    key={employee.id}
                    className="border-t border-white/10 transition hover:bg-cyan-500/5"
                  >
                    <td className="px-6 py-4 font-mono text-cyan-100">
                      {employee.employee_code || "-"}
                    </td>
                    <td className="px-6 py-4 font-medium text-slate-100">
                      <Link
                        href={`/dashboard/employees/${employee.id}`}
                        className="cursor-pointer transition-colors duration-200 hover:text-cyan-400 hover:underline"
                      >
                        {employee.full_name}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-slate-200/90">
                      {employee.job_title ?? "-"}
                    </td>
                    <td className="px-6 py-4 text-cyan-100">
                      {employee.departmentName}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(employee)}
                          className="rounded-lg border border-cyan-300/40 bg-cyan-500/10 px-2 py-1 text-xs text-cyan-100 transition hover:bg-cyan-500/20"
                        >
                          <span className="inline-flex items-center gap-1">
                            <Pencil className="h-3.5 w-3.5" />
                            {t.edit}
                          </span>
                        </button>
                        {isAdminUser && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteEmployee(employee.id)}
                            className="rounded-lg border border-red-400/40 bg-red-500/10 px-2 py-1 text-xs text-red-200 transition hover:bg-red-500/20"
                          >
                            <span className="inline-flex items-center gap-1">
                              <Trash2 className="h-3.5 w-3.5" />
                              {t.delete}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredEmployees.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-300">
                {employeeSearchTerm.trim()
                  ? language === "ar"
                    ? "لا توجد نتائج مطابقة لبحثك."
                    : "No employees match your search."
                  : t.noEmployeesYet}
              </div>
            )}
          </div>
        )}
      </div>

      {!isLoading && (
        <div className="glass-card mt-4 inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs text-slate-200">
          <Users2 className="h-4 w-4 text-cyan-300" />
          {t.totalEmployees}: {filteredEmployees.length}
          {employeeSearchTerm.trim() ? (
            <span className="text-slate-400">/ {resolvedEmployees.length}</span>
          ) : null}
        </div>
      )}

      {showAddModal ? renderEmployeeModal("add") : null}
      {showEditModal ? renderEmployeeModal("edit") : null}

      {/* Excel Upload Modal */}
      <AnimatePresence>
        {showUploadModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
            onClick={() => !isUploading && setShowUploadModal(false)}
          >
            <motion.div
              initial={{ y: 20, opacity: 0, scale: 0.97 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: 10, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="glass-panel relative w-full max-w-2xl overflow-hidden rounded-3xl p-8"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              {/* Decorative Elements */}
              <div className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-violet-400 to-transparent" />
              <div className="pointer-events-none absolute -right-20 -top-20 h-48 w-48 rounded-full bg-violet-400/20 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-20 -left-20 h-48 w-48 rounded-full bg-cyan-400/20 blur-3xl" />

              {/* Header */}
              <div className="relative mb-8 text-center">
                <motion.div
                  initial={{ scale: 0, rotate: -180 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: 'spring', stiffness: 200, damping: 15 }}
                  className="mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl border-2 border-violet-300/50 bg-gradient-to-br from-violet-500/30 to-cyan-500/30 shadow-[0_0_40px_rgba(167,139,250,0.3)]"
                >
                  <FileSpreadsheet className="h-10 w-10 text-violet-200" />
                </motion.div>
                
                <h3 className="neon-title mb-2 text-2xl font-bold text-violet-100">
                  {language === 'ar' ? 'رفع بيانات الموظفين من إكسيل' : 'Upload Employees from Excel'}
                </h3>
                <p className="text-sm text-slate-300">
                  {language === 'ar' 
                    ? 'قم بتحميل نموذج الإكسيل أولاً، ثم املأه بالبيانات وارفعه هنا'
                    : 'Download the template first, fill it with data, then upload it here'
                  }
                </p>
              </div>

              {/* Upload Zone */}
              <div className="relative">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelUpload}
                  disabled={isUploading}
                  className="hidden"
                  id="excel-upload-input"
                />
                
                <label
                  htmlFor="excel-upload-input"
                  className={`group relative flex min-h-[200px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-violet-300/40 bg-gradient-to-br from-violet-500/10 to-cyan-500/10 p-8 transition-all duration-300 hover:border-violet-300/70 hover:bg-violet-500/20 ${
                    isUploading ? 'cursor-not-allowed opacity-60' : ''
                  }`}
                >
                  {isUploading ? (
                    <>
                      <motion.div
                        animate={{ rotate: 360 }}
                        transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                        className="mb-4 h-16 w-16 rounded-full border-4 border-violet-300/30 border-t-violet-300"
                      />
                      <p className="text-lg font-semibold text-violet-100">
                        {language === 'ar' ? 'جاري معالجة الملف...' : 'Processing file...'}
                      </p>
                      <p className="mt-2 text-sm text-slate-400">
                        {language === 'ar' ? 'يرجى الانتظار' : 'Please wait'}
                      </p>
                    </>
                  ) : (
                    <>
                      <motion.div
                        animate={{ y: [0, -10, 0] }}
                        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                      >
                        <UploadCloud className="h-16 w-16 text-violet-300" />
                      </motion.div>
                      <p className="mt-4 text-lg font-semibold text-violet-100">
                        {language === 'ar' ? 'اسحب الملف هنا أو انقر للاختيار' : 'Drag file here or click to select'}
                      </p>
                      <p className="mt-2 text-sm text-slate-400">
                        {language === 'ar' ? 'يدعم: .xlsx, .xls, .csv' : 'Supports: .xlsx, .xls, .csv'}
                      </p>
                    </>
                  )}
                </label>
              </div>

              {/* Instructions */}
              <div className="relative mt-6 rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 flex-shrink-0 text-emerald-400" />
                  <div className="text-sm text-slate-300">
                    <p className="font-semibold text-emerald-200">
                      {language === 'ar' ? 'تعليمات الاستيراد:' : 'Import Instructions:'}
                    </p>
                    <ul className="mt-2 space-y-1 text-xs">
                      <li>• {language === 'ar' ? 'تأكد من وجود الأعمدة المطلوبة في الملف' : 'Ensure required columns exist in file'}</li>
                      <li>• {language === 'ar' ? 'يجب أن يكون department_id رقماً صحيحاً' : 'department_id must be a valid number'}</li>
                      <li>• {language === 'ar' ? 'البريد الإلكتروني والهواتف اختيارية' : 'Emails and phones are optional'}</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* Close Button */}
              <button
                onClick={() => setShowUploadModal(false)}
                disabled={isUploading}
                className="mt-6 w-full rounded-xl border border-white/20 bg-slate-900/40 px-4 py-3 text-sm text-slate-200 transition hover:bg-slate-900/60 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {language === 'ar' ? 'إغلاق' : 'Close'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className={`fixed bottom-5 ${language === 'ar' ? 'left-5' : 'right-5'} z-[60] rounded-xl border px-5 py-3 text-sm shadow-[0_0_30px_rgba(2,132,199,0.3)] backdrop-blur-xl ${
              toast.type === "success"
                ? "border-emerald-300/40 bg-emerald-500/20 text-emerald-100"
                : "border-red-300/40 bg-red-500/20 text-red-100"
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === 'success' ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <X className="h-5 w-5" />
              )}
              {toast.message}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
