"use client";

import Link from "next/link";
import {
  ChangeEvent,
  Component,
  DragEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowRight,
  CalendarDays,
  Download,
  FileDown,
  FileSpreadsheet,
  FileUp,
  Loader2,
  Phone,
  Plus,
  Printer,
  Save,
  UploadCloud,
  UserRound,
  X,
} from "lucide-react";
import { ProviderBillingWorkspace } from "@/components/provider-billing-workspace";
import { getCoreBillingProvider } from "@/lib/core-billing-providers";

class BillingArchiveBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-3xl border border-amber-300/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          PDF archive section failed to load. Vodafone lines ledger above is unaffected.
        </div>
      );
    }
    return this.props.children;
  }
}

type Employee = {
  id: number;
  full_name: string | null;
  job_title?: string | null;
};

type VodafoneLine = {
  id: string;
  employee_id: number | null;
  phone_number: string;
  package_type: string;
  package_price: number;
  extra_recharge_cost: number;
};

type BillingRow = {
  id?: number;
  local_id: string;
  employee_id: number | null;
  line_id: string | null;
  line_usage_status?: "spare" | "unused" | null;
  phone_number: string;
  package_type: string;
  package_price: number;
  extra_recharges: number;
  extra_recharge_cost: number;
  total_amount?: number | null;
  isSaving?: boolean;
};

type MonthlyInvoiceRecord = {
  id?: number;
  billing_year: number;
  billing_month: number;
  file_url: string;
  storage_path: string;
};

type LineConflict = {
  phone_number: string;
  existing_employee_id: number | null;
  existing_employee_name: string;
  existing_employee_job_title: string;
  package_type: string;
  package_price: number;
};

const monthOptions = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

const packageTiers = [
  "2025 Business Flex 15",
  "2025 Business Flex 80",
  "2025 Business Flex 115",
  "2025 Business Flex 175",
  "2026 Red Business Control 415",
];

const packageMonthlyCharges: Record<string, number> = {
  "2025 Business Flex 15": 15,
  "2025 Business Flex 80": 40,
  "2025 Business Flex 115": 57.5,
  "2025 Business Flex 175": 87.5,
  "2026 Red Business Control 415": 207.5,
};

const lineUsageStorageKey = "vodafone_line_usage_status_v1";
const spareLineOption = "__line_spare__";
const unusedLineOption = "__line_unused__";

const templateHeaders = [
  "Employee Name",
  "Phone Number",
  "Package Type",
  "Package Price",
  "Extra Recharges",
];

const getString = (record: Record<string, unknown>, keys: string[], fallback = "") => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }

  return fallback;
};

const getNumber = (record: Record<string, unknown>, keys: string[], fallback = 0) => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && !Number.isNaN(Number(value))) {
      return Number(value);
    }
  }

  return fallback;
};

const normalizeText = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

const createEmptyRow = (year: number, month: number): BillingRow => ({
  local_id: `new-${year}-${month}-${crypto.randomUUID()}`,
  employee_id: null,
  line_id: null,
  phone_number: "",
  package_type: packageTiers[0],
  package_price: 0,
  extra_recharges: 0,
  extra_recharge_cost: 25,
  total_amount: 0,
});

const calculateTotal = (row: BillingRow) =>
  Number(row.package_price || 0) + Number(row.extra_recharges || 0) * Number(row.extra_recharge_cost || 0);

const toLine = (record: Record<string, unknown>): VodafoneLine => ({
  id: String(record.id),
  employee_id: getNumber(record, ["employee_id"], 0) || null,
  phone_number: getString(record, ["phone_number", "mobile_number", "line_number", "number"]),
  package_type: getString(record, ["package_type", "package_name", "plan_name"], packageTiers[0]),
  package_price: getNumber(record, ["package_price", "monthly_price", "price"], 0),
  extra_recharge_cost: getNumber(record, ["extra_recharge_cost", "recharge_cost"], 25),
});

const toBillingRow = (record: Record<string, unknown>): BillingRow => ({
  id: getNumber(record, ["id"], 0) || undefined,
  local_id: String(record.id ?? crypto.randomUUID()),
  employee_id: getNumber(record, ["employee_id"], 0) || null,
  line_id: getString(record, ["line_id"]) || null,
  phone_number: getString(record, ["phone_number", "mobile_number", "line_number", "number"]),
  package_type: getString(record, ["package_type"], ""),
  package_price: getNumber(record, ["package_price"], 0),
  extra_recharges: getNumber(record, ["extra_recharges"], 0),
  extra_recharge_cost: getNumber(record, ["extra_recharge_cost"], 25),
  total_amount: getNumber(record, ["total_amount"], 0),
});

export default function VodafoneBusinessBillPage() {
  const now = new Date();
  const [billingYear, setBillingYear] = useState(now.getFullYear());
  const [billingMonth, setBillingMonth] = useState(now.getMonth() + 1);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [lines, setLines] = useState<VodafoneLine[]>([]);
  const [rows, setRows] = useState<BillingRow[]>([]);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [officialInvoice, setOfficialInvoice] = useState<MonthlyInvoiceRecord | null>(null);
  const [lineConflict, setLineConflict] = useState<LineConflict | null>(null);
  const [lineUsageStatuses, setLineUsageStatuses] = useState<Record<string, "spare" | "unused">>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [currentUsername, setCurrentUsername] = useState<string | null>(null);
  const [isUnauthorized, setIsUnauthorized] = useState(false);
  const saveTimers = useRef<Record<string, number>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lineUsageStatusesRef = useRef<Record<string, "spare" | "unused">>({});

  const years = useMemo(() => {
    const start = now.getFullYear() - 2;
    return Array.from({ length: 6 }, (_, index) => start + index);
  }, [now]);

  const employeesById = useMemo(
    () => new Map(employees.map((employee) => [Number(employee.id), employee])),
    [employees],
  );

  const linesById = useMemo(() => new Map(lines.map((line) => [line.id, line])), [lines]);

  const selectedRow = rows.find((row) => row.local_id === selectedRowId) ?? rows[0] ?? null;
  const selectedEmployee = selectedRow?.employee_id ? employeesById.get(selectedRow.employee_id) : null;
  const selectedLine = selectedRow?.line_id ? linesById.get(selectedRow.line_id) : null;
  const totalMonthBill = rows.reduce((total, row) => total + calculateTotal(row), 0);
  const isAdmin = userRole === "admin";
  const isClosedMonth =
    billingYear < now.getFullYear() ||
    (billingYear === now.getFullYear() && billingMonth < now.getMonth() + 1);
  const canEdit = isAdmin || !isClosedMonth;

  useEffect(() => {
    const role = localStorage.getItem("user_role");
    const username = localStorage.getItem("ops_matrix_username")?.toLowerCase().trim();
    
    setUserRole(role);
    setCurrentUsername(username || null);
    
    // Check if user is authorized to access Vodafone page
    if (username !== "m_3002" && role !== "admin") {
      setIsUnauthorized(true);
      return;
    }
    
    try {
      const saved = localStorage.getItem(lineUsageStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, "spare" | "unused">;
        lineUsageStatusesRef.current = parsed;
        setLineUsageStatuses(parsed);
      }
    } catch {
      setLineUsageStatuses({});
    }
  }, []);

  const persistLineUsageStatuses = (nextStatuses: Record<string, "spare" | "unused">) => {
    lineUsageStatusesRef.current = nextStatuses;
    setLineUsageStatuses(nextStatuses);
    localStorage.setItem(lineUsageStorageKey, JSON.stringify(nextStatuses));
  };

  const fetchBaseRelations = useCallback(async () => {
    try {
      const res = await fetch("/api/invoices/vodafone?resource=relations", { cache: "no-store" });
      const json = await res.json().catch(() => ({ ok: false }));
      if (!res.ok || !json.ok) return { lines: [] as VodafoneLine[] };
      setEmployees((json.employees as Employee[]) ?? []);
      const mappedLines = ((json.lines as Record<string, unknown>[]) ?? []).map(toLine);
      setLines(mappedLines);
      return { lines: mappedLines };
    } catch {
      return { lines: [] as VodafoneLine[] };
    }
  }, []);

  const mapLedgerRecords = useCallback(
    (records: Record<string, unknown>[], linesSource: VodafoneLine[]) => {
      const linesMap = new Map(linesSource.map((line) => [line.id, line]));

      return records.map((record) => {
        const row = toBillingRow(record);
        const joinedLine = record.vodafone_lines;
        const joined =
          joinedLine && typeof joinedLine === "object" && !Array.isArray(joinedLine)
            ? toLine({
                id: row.line_id || getString(joinedLine as Record<string, unknown>, ["id"]),
                ...(joinedLine as Record<string, unknown>),
              })
            : null;
        const line =
          joined ||
          (row.line_id ? linesMap.get(row.line_id) : null) ||
          null;

        return {
          ...row,
          employee_id: row.employee_id || line?.employee_id || null,
          phone_number: row.phone_number || line?.phone_number || "",
          package_type: row.package_type || line?.package_type || packageTiers[0],
          package_price:
            row.package_price ||
            line?.package_price ||
            packageMonthlyCharges[row.package_type || line?.package_type || ""] ||
            0,
          extra_recharge_cost:
            row.extra_recharge_cost || line?.extra_recharge_cost || 25,
          line_usage_status:
            row.employee_id || line?.employee_id
              ? null
              : row.line_id
                ? lineUsageStatusesRef.current[row.line_id] ?? null
                : null,
        } satisfies BillingRow;
      });
    },
    [],
  );

  const fetchMonthlyLedger = useCallback(async (linesSource?: VodafoneLine[]) => {
    setIsLoading(true);
    const activeLines = linesSource ?? lines;

    const ledgerJson = await fetch(
      `/api/invoices/vodafone?resource=ledger&year=${billingYear}&month=${billingMonth}`,
      { cache: "no-store" },
    )
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "network" }));
    const ledgerResult = ledgerJson.ok
      ? { data: (ledgerJson.rows as Record<string, unknown>[]) ?? [], error: null as null | { message: string } }
      : { data: null, error: { message: ledgerJson.error || "load failed" } };
    const invoiceResult = ledgerJson.ok
      ? { data: (ledgerJson.invoice ?? null) as unknown, error: null as null | { message: string } }
      : { data: null, error: { message: ledgerJson.error || "load failed" } };

    if (ledgerResult.error) {
      setMessage(`Ledger load failed: ${ledgerResult.error.message}`);
      setRows([]);
    } else {
      let nextRows = mapLedgerRecords(
        ((ledgerResult.data as Record<string, unknown>[]) ?? []),
        activeLines,
      );

      // If selected month is empty, open the latest month that already has saved data.
      if (!nextRows.length) {
        const latestJson = await fetch("/api/invoices/vodafone?resource=latest", { cache: "no-store" })
          .then((r) => r.json())
          .catch(() => ({ ok: false }));
        const latestRows = latestJson.ok && latestJson.latest ? [latestJson.latest] : [];

        const latest = latestRows?.[0] as
          | { billing_year?: number; billing_month?: number }
          | undefined;

        if (
          latest?.billing_year &&
          latest?.billing_month &&
          (latest.billing_year !== billingYear || latest.billing_month !== billingMonth)
        ) {
          setBillingYear(Number(latest.billing_year));
          setBillingMonth(Number(latest.billing_month));
          setMessage(
            `Opened ${monthOptions.find((month) => month.value === Number(latest.billing_month))?.label} ${latest.billing_year} because it has the latest saved Vodafone lines.`,
          );
          setIsLoading(false);
          return;
        }
      }

      if (!nextRows.length && !isClosedMonth) {
        const sourceYear = billingMonth === 1 ? billingYear - 1 : billingYear;
        const sourceMonth = billingMonth === 1 ? 12 : billingMonth - 1;
        const prevJson = await fetch(
          `/api/invoices/vodafone?resource=ledger&year=${sourceYear}&month=${sourceMonth}`,
          { cache: "no-store" },
        )
          .then((r) => r.json())
          .catch(() => ({ ok: false }));
        const previousRows = prevJson.ok ? (prevJson.rows as Record<string, unknown>[]) : null;
        const previousError = prevJson.ok ? null : { message: prevJson.error || "load failed" };

        if (!previousError && previousRows?.length) {
          const previousMapped = mapLedgerRecords(
            previousRows as Record<string, unknown>[],
            activeLines,
          );
          const copyPayload = previousMapped
            .filter((row) => row.employee_id || row.line_id)
            .map((row) => ({
              billing_year: billingYear,
              billing_month: billingMonth,
              employee_id: row.employee_id,
              line_id: row.line_id,
              package_price: Number(row.package_price || 0),
              extra_recharges: Number(row.extra_recharges || 0),
              extra_recharge_cost: Number(row.extra_recharge_cost || 0),
            }));

          if (copyPayload.length) {
            const copyJson = await fetch("/api/invoices/vodafone", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ action: "upsertBilling", rows: copyPayload }),
            })
              .then((r) => r.json())
              .catch(() => ({ ok: false }));
            const copiedRows = copyJson.ok ? (copyJson.rows as Record<string, unknown>[]) : null;
            const copyError = copyJson.ok ? null : { message: copyJson.error || "rollover failed" };

            if (copyError) {
              setMessage(`Month rollover failed: ${copyError.message}`);
            } else {
              nextRows = mapLedgerRecords(
                ((copiedRows as Record<string, unknown>[]) ?? []),
                activeLines,
              );
              setMessage(
                `Opened ${monthOptions.find((month) => month.value === billingMonth)?.label} ${billingYear} by rolling over ${nextRows.length} rows from the previous month.`,
              );
            }
          }
        }
      }
      setRows(nextRows);
      setSelectedRowId(nextRows[0]?.local_id ?? null);
    }

    if (!invoiceResult.error && invoiceResult.data) {
      const record = invoiceResult.data as MonthlyInvoiceRecord;
      setOfficialInvoice(record);
    } else {
      setOfficialInvoice(null);
    }

    setIsLoading(false);
  }, [billingMonth, billingYear, isClosedMonth, lines, mapLedgerRecords]);

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      const { lines: loadedLines } = await fetchBaseRelations();
      if (cancelled) return;
      await fetchMonthlyLedger(loadedLines);
    };

    void boot();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billingMonth, billingYear]);

  const ensureLineForRow = useCallback(
    async (row: BillingRow) => {
      const phoneNumber = row.phone_number.trim();

      if (row.line_id) {
        await fetch("/api/invoices/vodafone", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "saveLine",
            id: row.line_id,
            line: {
              employee_id: row.employee_id,
              phone_number: phoneNumber,
              package_type: row.package_type,
              package_price: Number(row.package_price || 0),
            },
          }),
        }).catch(() => {});

        return row.line_id;
      }

      if (!row.employee_id || !phoneNumber) {
        return null;
      }

      const existingLine = lines.find(
        (line) =>
          normalizeText(line.phone_number) === normalizeText(phoneNumber) &&
          (!line.employee_id || line.employee_id === row.employee_id),
      );

      if (existingLine) {
        return existingLine.id;
      }

      const lineJson = await fetch("/api/invoices/vodafone", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "saveLine",
          line: {
            employee_id: row.employee_id,
            phone_number: phoneNumber,
            package_type: row.package_type,
            package_price: Number(row.package_price || 0),
          },
        }),
      })
        .then((r) => r.json())
        .catch(() => ({ ok: false }));

      if (!lineJson.ok) {
        setMessage(`Phone line creation failed: ${lineJson.error || "unknown error"}`);
        return null;
      }

      const createdLine = toLine(lineJson.line as Record<string, unknown>);
      setLines((current) => [...current, createdLine]);
      return createdLine.id;
    },
    [lines],
  );

  const saveRowImmediately = useCallback(
    async (row: BillingRow) => {
      if (!canEdit) {
        setMessage("This month is locked. Only admin can edit closed months.");
        return;
      }

      if (!row.phone_number.trim() || (!row.employee_id && !row.line_id)) return;

      setRows((current) =>
        current.map((item) => (item.local_id === row.local_id ? { ...item, isSaving: true } : item)),
      );

      const ensuredLineId = await ensureLineForRow(row);

      if (!ensuredLineId) {
        setRows((current) =>
          current.map((item) => (item.local_id === row.local_id ? { ...item, isSaving: false } : item)),
        );
        return;
      }

      const payload = {
        billing_year: billingYear,
        billing_month: billingMonth,
        employee_id: row.employee_id,
        line_id: ensuredLineId,
        package_price: Number(row.package_price || 0),
        extra_recharges: Number(row.extra_recharges || 0),
        extra_recharge_cost: Number(row.extra_recharge_cost || 0),
      };

      const saveJson = await fetch("/api/invoices/vodafone", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "saveRow", id: row.id || null, payload }),
      })
        .then((r) => r.json())
        .catch(() => ({ ok: false, error: "network" }));
      const data = saveJson.ok ? saveJson.row : null;
      const error = saveJson.ok ? null : { message: saveJson.error || "save failed" };

      if (error) {
        setMessage(`Save failed: ${error.message}`);
        setRows((current) =>
          current.map((item) => (item.local_id === row.local_id ? { ...item, isSaving: false } : item)),
        );
        return;
      }

      const savedRow = toBillingRow(data as Record<string, unknown>);
      setRows((current) =>
        current.map((item) =>
          item.local_id === row.local_id
            ? {
                ...savedRow,
                local_id: savedRow.local_id || item.local_id,
                phone_number: row.phone_number,
                package_type: row.package_type || savedRow.package_type,
                package_price: row.package_price || savedRow.package_price,
                extra_recharge_cost: row.extra_recharge_cost || savedRow.extra_recharge_cost,
                line_usage_status: row.line_usage_status ?? null,
                isSaving: false,
              }
            : item,
        ),
      );
      setMessage("Saved");
    },
    [billingMonth, billingYear, canEdit, ensureLineForRow],
  );

  const scheduleSave = useCallback(
    (row: BillingRow) => {
      window.clearTimeout(saveTimers.current[row.local_id]);
      saveTimers.current[row.local_id] = window.setTimeout(() => {
        void saveRowImmediately(row);
      }, 650);
    },
    [saveRowImmediately],
  );

  const flushRowSave = (localId: string) => {
    const row = rows.find((item) => item.local_id === localId);
    if (!row) return;

    window.clearTimeout(saveTimers.current[localId]);
    void saveRowImmediately(row);
  };

  const persistPendingRows = () => {
    rows.forEach((row) => {
      window.clearTimeout(saveTimers.current[row.local_id]);
      if ((row.employee_id || row.line_id) && row.phone_number.trim()) {
        void saveRowImmediately(row);
      }
    });
  };

  const patchRow = (localId: string, patch: Partial<BillingRow>) => {
    if (!canEdit) {
      setMessage("This month is locked. Only admin can edit closed months.");
      return;
    }

    setRows((current) => {
      const nextRows = current.map((row) => {
        if (row.local_id !== localId) return row;

        const nextRow = {
          ...row,
          ...patch,
        };

        nextRow.total_amount = calculateTotal(nextRow);
        scheduleSave(nextRow);
        return nextRow;
      });

      return nextRows;
    });
  };

  const handleEmployeeChange = (row: BillingRow, employeeIdValue: string) => {
    const isSpare = employeeIdValue === spareLineOption;
    const isUnused = employeeIdValue === unusedLineOption;
    const employeeId = isSpare || isUnused || !employeeIdValue ? null : Number(employeeIdValue);
    const lineUsageStatus = isSpare ? "spare" : isUnused ? "unused" : null;
    const nextRow: BillingRow = {
      ...row,
      employee_id: employeeId,
      line_id: row.line_id,
      line_usage_status: lineUsageStatus,
    };

    const statusKey = row.line_id || row.phone_number.trim();
    if (statusKey) {
      const nextStatuses = { ...lineUsageStatuses };
      if (lineUsageStatus) {
        nextStatuses[statusKey] = lineUsageStatus;
      } else {
        delete nextStatuses[statusKey];
      }
      persistLineUsageStatuses(nextStatuses);
    }

    setRows((current) =>
      current.map((item) =>
        item.local_id === row.local_id
          ? {
              ...nextRow,
              total_amount: calculateTotal(nextRow),
              isSaving: true,
            }
          : item,
      ),
    );

    window.clearTimeout(saveTimers.current[row.local_id]);
    void saveRowImmediately(nextRow);
  };

  const handleLineChange = (row: BillingRow, lineId: string) => {
    const line = linesById.get(lineId);

    patchRow(row.local_id, {
      line_id: lineId || null,
      employee_id: line?.employee_id ?? row.employee_id,
      package_type: line?.package_type ?? row.package_type,
      package_price: line?.package_price ?? row.package_price,
      extra_recharge_cost: line?.extra_recharge_cost ?? row.extra_recharge_cost,
    });
  };

  const addRow = () => {
    if (!canEdit) {
      setMessage("This month is locked. Only admin can add lines.");
      return;
    }

    const nextRow = createEmptyRow(billingYear, billingMonth);
    setRows((current) => [...current, nextRow]);
    setSelectedRowId(nextRow.local_id);
  };

  const showLineConflictIfNeeded = (row: BillingRow, phoneNumber: string) => {
    if (!phoneNumber.trim() || !row.employee_id) return false;

    const existingLine = lines.find(
      (line) =>
        normalizeText(line.phone_number) === normalizeText(phoneNumber) &&
        Boolean(line.employee_id) &&
        line.employee_id !== row.employee_id,
    );

    if (!existingLine) return false;

    const owner = existingLine.employee_id ? employeesById.get(existingLine.employee_id) : null;

    setLineConflict({
      phone_number: existingLine.phone_number,
      existing_employee_id: existingLine.employee_id,
      existing_employee_name: owner?.full_name ?? "Unknown employee",
      existing_employee_job_title: owner?.job_title ?? "No job title",
      package_type: existingLine.package_type,
      package_price: existingLine.package_price,
    });

    return true;
  };

  const downloadBlankTemplate = async () => {
    const XLSX = await import("xlsx");
    const worksheet = XLSX.utils.aoa_to_sheet([templateHeaders]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Vodafone Template");
    XLSX.writeFile(workbook, `vodafone-template-${billingYear}-${billingMonth}.xlsx`);
  };

  const handleBulkUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) {
      setMessage("This month is locked. Only admin can upload data.");
      event.target.value = "";
      return;
    }

    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: "array" });
      const worksheet = workbook.Sheets[workbook.SheetNames[0]];
      const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: "" });

      const payload = records
        .map((record) => {
          const employeeName = getString(record, ["Employee Name"]);
          const phoneNumber = getString(record, ["Phone Number"]);
          const employee = employees.find((item) => normalizeText(item.full_name ?? "") === normalizeText(employeeName));
          const line = lines.find((item) => normalizeText(item.phone_number) === normalizeText(phoneNumber));

          if (!employee || !line) return null;

          const packagePrice = getNumber(record, ["Package Price"], line.package_price);
          const extraRecharges = getNumber(record, ["Extra Recharges"], 0);
          const extraRechargeCost = line.extra_recharge_cost;

          return {
            billing_year: billingYear,
            billing_month: billingMonth,
            employee_id: Number(employee.id),
            line_id: line.id,
            package_price: packagePrice,
            extra_recharges: extraRecharges,
            extra_recharge_cost: extraRechargeCost,
          };
        })
        .filter(Boolean);

      if (!payload.length) {
        setMessage("No matched rows found in uploaded sheet.");
        return;
      }

      const bulkJson = await fetch("/api/invoices/vodafone", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "upsertBilling", rows: payload }),
      })
        .then((r) => r.json())
        .catch(() => ({ ok: false, error: "network" }));

      if (!bulkJson.ok) {
        setMessage(`Bulk upload failed: ${bulkJson.error || "unknown error"}`);
        return;
      }

      setMessage(`Uploaded ${payload.length} rows`);
      await fetchMonthlyLedger();
    } finally {
      event.target.value = "";
    }
  };

  const uploadOfficialInvoice = async (file: File) => {
    if (!file) return;

    if (!canEdit) {
      setMessage("This month is locked. Only admin can upload official invoices.");
      return;
    }

    setIsUploading(true);
    const path = `${billingYear}/${String(billingMonth).padStart(2, "0")}/invoice.pdf`;

    const body = new FormData();
    body.append("billing_year", String(billingYear));
    body.append("billing_month", String(billingMonth));
    body.append("file", file);
    const invJson = await fetch("/api/invoices/vodafone", { method: "POST", body })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "network" }));

    if (!invJson.ok) {
      setMessage(`Invoice upload failed: ${invJson.error || "unknown error"}`);
    } else {
      setOfficialInvoice(invJson.invoice as MonthlyInvoiceRecord);
      setMessage("Official invoice uploaded");
    }

    setIsUploading(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!canEdit) {
      setMessage("This month is locked. Only admin can upload or replace invoices for closed months.");
      return;
    }

    const file = event.dataTransfer.files?.[0];
    if (file) void uploadOfficialInvoice(file);
  };

  return (
    <main dir="ltr" className="min-h-screen bg-transparent p-4 text-slate-100 print:bg-white print:p-0 print:text-black sm:p-8">
      <style jsx global>{`
        @media print {
          aside,
          nav,
          .no-print {
            display: none !important;
          }

          main {
            background: white !important;
          }

          .print-sheet {
            border: 0 !important;
            box-shadow: none !important;
            color: #111827 !important;
          }
        }
      `}</style>

      <section className="print-sheet glass-panel mx-auto max-w-7xl space-y-5 rounded-[2rem] p-5 shadow-[0_30px_90px_rgba(2,6,23,0.45)] sm:p-7">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/dashboard/subscriptions"
            className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-sm text-zinc-300 transition hover:border-cyan-400/40 hover:text-cyan-200"
          >
            <ArrowRight className="h-4 w-4" />
            Back to Subscriptions
          </Link>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={downloadBlankTemplate}
              className="inline-flex items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-sm text-zinc-200 transition hover:border-blue-400/40 hover:text-blue-200"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Download Blank Excel Template
            </button>
            <label
              className={`inline-flex items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-sm text-zinc-200 transition hover:border-emerald-400/40 hover:text-emerald-200 ${
                canEdit ? "cursor-pointer" : "cursor-not-allowed opacity-45"
              }`}
            >
              <FileUp className="h-4 w-4" />
              Bulk Upload Data
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                disabled={!canEdit}
                onChange={handleBulkUpload}
              />
            </label>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-sm text-zinc-200 transition hover:border-amber-400/40 hover:text-amber-200"
            >
              <Printer className="h-4 w-4" />
              Export PDF / Print Sheet
            </button>
          </div>
        </div>

        <header className="relative overflow-hidden rounded-3xl border border-cyan-300/15 bg-slate-950/60 p-5 backdrop-blur-2xl">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgba(34,211,238,0.16),transparent_30%),radial-gradient(circle_at_82%_20%,rgba(16,185,129,0.12),transparent_32%)]" />
          <p className="relative mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
            <Phone className="h-3.5 w-3.5" />
            Vodafone Business Bill
          </p>
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="neon-title text-2xl font-black tracking-tight text-white print:text-black sm:text-4xl">
                Vodafone Monthly Bill Management
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300 print:text-zinc-700">
                A monthly employee-linked Vodafone ledger with historical package pricing, manual phone numbers, and official invoice storage.
              </p>
            </div>

            <div className="no-print grid grid-cols-2 gap-3">
              <label className="text-xs text-zinc-400">
                Year
                <select
                  value={billingYear}
                  onChange={(event) => {
                    persistPendingRows();
                    setBillingYear(Number(event.target.value));
                  }}
                  className="mt-2 w-full rounded-2xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400/50"
                >
                  {years.map((year) => (
                    <option key={year} value={year}>
                      {year}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-zinc-400">
                Month
                <select
                  value={billingMonth}
                  onChange={(event) => {
                    persistPendingRows();
                    setBillingMonth(Number(event.target.value));
                  }}
                  className="mt-2 w-full rounded-2xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition focus:border-cyan-400/50"
                >
                  {monthOptions.map((month) => (
                    <option key={month.value} value={month.value}>
                      {month.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </header>

        {isClosedMonth && (
          <div
            className={`no-print rounded-3xl border px-5 py-4 text-sm ${
              canEdit
                ? "border-amber-300/25 bg-amber-500/10 text-amber-100"
                : "border-rose-300/25 bg-rose-500/10 text-rose-100"
            }`}
          >
            {canEdit
              ? "Closed billing month: admin override is active, so edits and invoice replacements are allowed."
              : "Closed billing month: this ledger is read-only. Only the admin account can edit previous months or replace the official invoice."}
          </div>
        )}

        <section className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="rounded-3xl border border-zinc-800 bg-zinc-900/35 p-4">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
                  Monthly Ledger
                </p>
                <h2 className="mt-1 text-xl font-bold text-white print:text-black">
                  {monthOptions.find((month) => month.value === billingMonth)?.label} {billingYear}
                </h2>
              </div>
              <button
                type="button"
                onClick={addRow}
                disabled={!canEdit}
                className="no-print inline-flex items-center gap-2 rounded-2xl border border-cyan-400/30 bg-cyan-500/10 px-4 py-2 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Plus className="h-4 w-4" />
                Add Line
              </button>
            </div>

            {isLoading ? (
              <div className="flex h-72 items-center justify-center">
                <Loader2 className="h-8 w-8 animate-spin text-cyan-300" />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1180px] border-separate border-spacing-y-2 text-sm">
                  <thead className="text-xs text-zinc-500">
                    <tr>
                      <th className="px-3 py-2 text-right font-medium">Employee Name</th>
                      <th className="px-3 py-2 text-right font-medium">Phone Number</th>
                      <th className="px-3 py-2 text-right font-medium">Package Type</th>
                      <th className="px-3 py-2 text-right font-medium">Package Price</th>
                      <th className="px-3 py-2 text-right font-medium">Extra Recharges</th>
                      <th className="px-3 py-2 text-right font-medium">Total Row Amount</th>
                      <th className="px-3 py-2 text-right font-medium">Save</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const rowTotal = calculateTotal(row);

                      return (
                        <tr
                          key={row.local_id}
                          onClick={() => setSelectedRowId(row.local_id)}
                          className="rounded-2xl bg-zinc-950 transition hover:bg-zinc-900/80"
                        >
                          <td className="rounded-r-2xl border-y border-r border-zinc-800 px-3 py-3">
                            <select
                              value={
                                row.employee_id ??
                                (row.line_usage_status === "spare"
                                  ? spareLineOption
                                  : row.line_usage_status === "unused"
                                    ? unusedLineOption
                                    : "")
                              }
                              onChange={(event) => handleEmployeeChange(row, event.target.value)}
                              onBlur={() => flushRowSave(row.local_id)}
                              disabled={!canEdit}
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-white outline-none focus:border-cyan-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <option value="">Select employee</option>
                              <option value={spareLineOption}>Spare line / خط احتياطي</option>
                              <option value={unusedLineOption}>Unused line / خط غير مستخدم</option>
                              {employees.map((employee) => (
                                <option key={employee.id} value={employee.id}>
                                  {employee.full_name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="border-y border-zinc-800 px-3 py-3">
                            <input
                              type="tel"
                              value={
                                row.phone_number ||
                                (row.line_id ? linesById.get(row.line_id)?.phone_number ?? "" : "")
                              }
                              onChange={(event) => {
                                const phoneNumber = event.target.value;
                                const hasConflict = showLineConflictIfNeeded(row, phoneNumber);

                                if (hasConflict) {
                                  patchRow(row.local_id, {
                                    phone_number: phoneNumber,
                                    line_id: null,
                                  });
                                  return;
                                }

                                const matchedLine = lines.find(
                                  (line) =>
                                    normalizeText(line.phone_number) === normalizeText(phoneNumber) &&
                                    (!row.employee_id || !line.employee_id || line.employee_id === row.employee_id),
                                );

                                patchRow(row.local_id, {
                                  phone_number: phoneNumber,
                                  line_id: matchedLine?.id ?? null,
                                  package_type: matchedLine?.package_type ?? row.package_type,
                                  package_price: matchedLine
                                    ? packageMonthlyCharges[matchedLine.package_type] ??
                                      matchedLine.package_price
                                    : row.package_price,
                                  extra_recharge_cost: matchedLine?.extra_recharge_cost ?? row.extra_recharge_cost,
                                });
                              }}
                              onBlur={() => flushRowSave(row.local_id)}
                              disabled={!canEdit}
                              placeholder="Type phone number"
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-white outline-none focus:border-cyan-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                          <td className="border-y border-zinc-800 px-3 py-3">
                            <select
                              value={row.package_type}
                              onChange={(event) => {
                                const packageType = event.target.value;
                                patchRow(row.local_id, {
                                  package_type: packageType,
                                  package_price:
                                    packageMonthlyCharges[packageType] ?? row.package_price,
                                });
                              }}
                              onBlur={() => flushRowSave(row.local_id)}
                              disabled={!canEdit}
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-white outline-none focus:border-cyan-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {packageTiers.map((tier) => (
                                <option key={tier} value={tier}>
                                  {tier}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="border-y border-zinc-800 px-3 py-3">
                            <input
                              type="number"
                              value={row.package_price}
                              onChange={(event) =>
                                patchRow(row.local_id, { package_price: Number(event.target.value) })
                              }
                              onBlur={() => flushRowSave(row.local_id)}
                              disabled={!canEdit}
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-white outline-none focus:border-cyan-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                          <td className="border-y border-zinc-800 px-3 py-3">
                            <input
                              type="number"
                              min={0}
                              value={row.extra_recharges}
                              onChange={(event) =>
                                patchRow(row.local_id, { extra_recharges: Number(event.target.value) })
                              }
                              onBlur={() => flushRowSave(row.local_id)}
                              disabled={!canEdit}
                              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-white outline-none focus:border-cyan-400/50 disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                          <td className="border-y border-zinc-800 px-3 py-3 font-mono font-bold text-cyan-100">
                            {rowTotal.toLocaleString("en-US", {
                              style: "currency",
                              currency: "EGP",
                            })}
                          </td>
                          <td className="rounded-l-2xl border-y border-l border-zinc-800 px-3 py-3">
                            <button
                              type="button"
                              onClick={() => flushRowSave(row.local_id)}
                              disabled={!canEdit || row.isSaving}
                              className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-300 transition hover:border-cyan-300/35 hover:text-cyan-100 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              {row.isSaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                              {row.isSaving ? "Saving" : "Save now"}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5} className="px-3 py-5 text-left text-lg font-black text-white print:text-black">
                        Total Month Bill
                      </td>
                      <td colSpan={2} className="px-3 py-5 font-mono text-2xl font-black text-cyan-200 print:text-black">
                        {totalMonthBill.toLocaleString("en-US", {
                          style: "currency",
                          currency: "EGP",
                        })}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          <aside className="rounded-3xl border border-zinc-800 bg-zinc-900/35 p-5">
            <p className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
              Profile Sync
            </p>
            <div className="rounded-3xl border border-zinc-800 bg-zinc-950 p-5">
              <div className="mb-4 flex items-center gap-3">
                <div className="rounded-2xl border border-cyan-400/25 bg-cyan-500/10 p-3 text-cyan-200">
                  <UserRound className="h-5 w-5" />
                </div>
                <div>
                  {selectedEmployee ? (
                    <Link
                      href={`/dashboard/employees/${selectedEmployee.id}`}
                      className="font-bold text-white transition hover:text-cyan-200 hover:underline print:text-black"
                    >
                      {selectedEmployee.full_name}
                    </Link>
                  ) : (
                    <h3 className="font-bold text-white print:text-black">Select an employee</h3>
                  )}
                  <p className="text-xs text-zinc-500">{selectedEmployee?.job_title ?? "Vodafone profile card"}</p>
                </div>
              </div>
              <div className="space-y-3 text-sm">
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
                  <p className="text-zinc-500">Phone Number</p>
                  <p className="mt-1 font-mono text-white print:text-black">
                    {selectedRow?.phone_number || selectedLine?.phone_number || "No phone number entered"}
                  </p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
                  <p className="text-zinc-500">Assigned Package</p>
                  <p className="mt-1 text-white print:text-black">{selectedRow?.package_type ?? "-"}</p>
                </div>
                <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
                  <p className="text-zinc-500">Historical Monthly Price</p>
                  <p className="mt-1 font-mono text-white print:text-black">
                    {(selectedRow?.package_price ?? 0).toLocaleString("en-US", {
                      style: "currency",
                      currency: "EGP",
                    })}
                  </p>
                </div>
              </div>
            </div>
            {message && (
              <p className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-xs text-zinc-300">
                {message}
              </p>
            )}
          </aside>
        </section>

        <section
          className="no-print rounded-3xl border border-cyan-300/15 bg-slate-950/55 p-5 backdrop-blur-2xl"
          onDragOver={(event) => event.preventDefault()}
          onDrop={handleDrop}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300/80">
                Official Bill File Storage
              </p>
              <h2 className="mt-2 text-xl font-bold text-white">Upload Official Monthly Invoice</h2>
              <p className="mt-2 text-sm text-slate-400">
                Drop a PDF here or choose it manually. It will be stored at vodafone-invoices/{billingYear}/
                {String(billingMonth).padStart(2, "0")}/invoice.pdf and remain available below.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                disabled={!canEdit}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadOfficialInvoice(file);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading || !canEdit}
                className="inline-flex items-center gap-2 rounded-2xl border border-cyan-400/30 bg-cyan-500/10 px-5 py-3 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UploadCloud className="h-4 w-4" />}
                Upload PDF
              </button>
              {officialInvoice?.file_url && (
                <a
                  href={officialInvoice.file_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 px-5 py-3 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/20"
                >
                  <Download className="h-4 w-4" />
                  Download Official Invoice
                </a>
              )}
            </div>
          </div>
          <div className="mt-5 rounded-3xl border border-dashed border-cyan-300/20 bg-slate-950/70 p-8 text-center text-slate-400">
            <FileDown className="mx-auto mb-3 h-8 w-8 text-cyan-200" />
            Drop official Vodafone PDF invoice here
          </div>
          {officialInvoice?.file_url && (
            <div className="mt-5 rounded-3xl border border-emerald-300/20 bg-emerald-500/10 p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-200/80">
                    Current Official Invoice
                  </p>
                  <h3 className="mt-2 text-lg font-bold text-white">
                    Vodafone invoice for {monthOptions.find((month) => month.value === billingMonth)?.label} {billingYear}
                  </h3>
                  <p className="mt-1 text-sm text-emerald-100/70">
                    Stored path: {officialInvoice.storage_path}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={officialInvoice.file_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 rounded-2xl border border-cyan-300/30 bg-cyan-500/10 px-5 py-3 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-500/20"
                  >
                    <FileDown className="h-4 w-4" />
                    View Invoice
                  </a>
                  <a
                    href={officialInvoice.file_url}
                    download
                    className="inline-flex items-center gap-2 rounded-2xl border border-emerald-300/30 bg-emerald-500/10 px-5 py-3 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-500/20"
                  >
                    <Download className="h-4 w-4" />
                    Download Invoice
                  </a>
                </div>
              </div>
            </div>
          )}
        </section>
      </section>

      <section className="mx-auto mt-8 w-full max-w-7xl px-1">
        <BillingArchiveBoundary>
          <ProviderBillingWorkspace
            provider={
              getCoreBillingProvider("vodafone") ?? {
                id: "vodafone",
                name: "Vodafone Business Bill",
                name_ar: "فودافون بزنس",
                abbreviation: "VB",
                currency: "EGP",
              }
            }
            embed
            showProfileEditor={false}
          />
        </BillingArchiveBoundary>
      </section>

      {lineConflict && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-3xl border border-cyan-300/20 bg-slate-950/95 p-6 shadow-[0_0_70px_rgba(34,211,238,0.18)]">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-300">
                  Existing Vodafone Line
                </p>
                <h2 className="mt-2 text-2xl font-black text-white">
                  This phone line is already assigned
                </h2>
                <p className="mt-2 text-sm leading-6 text-slate-400">
                  The phone number you entered already exists in the system with another employee profile.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLineConflict(null)}
                className="rounded-2xl border border-white/10 bg-white/[0.04] p-2 text-slate-300 transition hover:border-cyan-300/35 hover:text-cyan-100"
                aria-label="Close conflict popup"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 rounded-3xl border border-white/10 bg-white/[0.03] p-4">
              <div className="grid gap-1">
                <span className="text-xs text-slate-500">Phone Number</span>
                <span className="font-mono text-lg font-bold text-cyan-100">
                  {lineConflict.phone_number}
                </span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs text-slate-500">Current Employee</span>
                <span className="font-bold text-white">{lineConflict.existing_employee_name}</span>
                <span className="text-sm text-slate-400">{lineConflict.existing_employee_job_title}</span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs text-slate-500">Current Package</span>
                <span className="text-slate-100">{lineConflict.package_type}</span>
              </div>
              <div className="grid gap-1">
                <span className="text-xs text-slate-500">Package Price</span>
                <span className="font-mono text-slate-100">
                  {lineConflict.package_price.toLocaleString("en-US", {
                    style: "currency",
                    currency: "EGP",
                  })}
                </span>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setLineConflict(null)}
                className="rounded-2xl border border-cyan-300/30 bg-cyan-500/10 px-5 py-3 text-sm font-bold text-cyan-100 transition hover:bg-cyan-500/20"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}


