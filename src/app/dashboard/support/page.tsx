"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Cpu,
  Headphones,
  Laptop,
  Loader2,
  MessageSquareText,
  Monitor,
  Package,
  Phone,
  Send,
  ShieldCheck,
  Smartphone,
  Wrench,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { useLanguage } from "@/context/LanguageContext";
import { itUserProfiles } from "@/lib/it-user-pages";

type Employee = {
  id: number;
  full_name: string | null;
  job_title: string | null;
};

type Asset = {
  id: number;
  name: string | null;
  asset_tag: string | null;
  serial_number: string | null;
  category: string | null;
  model?: string | null;
  manufacturer?: string | null;
  specs?: string | null;
};

type TemporaryCustody = {
  id: number;
  employee_id: number;
  asset_id: number | null;
  status: string | null;
  end_date: string | null;
  end_time: string | null;
  duration_hours: number | null;
  assets?: Asset | Asset[] | null;
};

type Ticket = {
  id: number;
  employee_id: number;
  device_type: string | null;
  issue_type: string | null;
  issue_detail: string | null;
  notes: string | null;
  status: "open" | "accepted" | "delayed" | "completed" | string | null;
  assigned_to: string | null;
  target_resolution_time: string | null;
  delay_reason: string | null;
  delay_until: string | null;
  resolution_report: string | null;
  created_at: string | null;
  employee_name?: string;
  employee_job_title?: string;
};

type Toast = {
  type: "success" | "error";
  message: string;
} | null;

const deviceTypes = [
  { value: "laptop", label: "Ù„Ø§Ø¨ØªÙˆØ¨ | Laptop", icon: Laptop },
  { value: "pc", label: "ÙƒÙ…Ø¨ÙŠÙˆØªØ± Ù…ÙƒØªØ¨ | PC", icon: Monitor },
  { value: "phone", label: "ØªÙ„ÙŠÙÙˆÙ† Ø£Ø±Ø¶ÙŠ / SIP | Phone", icon: Phone },
];

const issueTypes = [
  "Ù‡Ø§Ø±Ø¯ ÙˆÙŠØ±",
  "Ø³ÙˆÙØª ÙˆÙŠØ±",
  "Ø§Ù†ØªØ±Ù†Øª",
  "ÙƒÙˆÙ„ Ø³Ù†ØªØ±",
  "Ø§Ù„Ø¯ÙˆÙ…ÙŠÙ† ÙˆØ§Ù„Ù€ AD",
  "Ø·Ù„Ø¨ Ù‚Ø·Ø¹Ø© ØºÙŠØ§Ø±",
  "Ø·Ù„Ø¨ Ø¥ÙƒØ³Ø³ÙˆØ§Ø±",
];

const issueDetails: Record<string, string[]> = {
  "Ù‡Ø§Ø±Ø¯ ÙˆÙŠØ±": [
    "Ø§Ù„Ø¬Ù‡Ø§Ø² Ù„Ø§ ÙŠØ¹Ù…Ù„",
    "Ø³Ø®ÙˆÙ†Ø© Ø£Ùˆ ØµÙˆØª Ø¹Ø§Ù„ÙŠ",
    "Ø§Ù„Ø´Ø§Ø´Ø© Ù„Ø§ ØªØ¹Ø±Ø¶",
    "Ù…Ø´ÙƒÙ„Ø© ÙÙŠ Ø§Ù„Ø¨Ø·Ø§Ø±ÙŠØ© Ø£Ùˆ Ø§Ù„Ø´Ø§Ø­Ù†",
  ],
  "Ø³ÙˆÙØª ÙˆÙŠØ±": [
    "Ø§Ù„Ù†Ø¸Ø§Ù… Ø¨Ø·ÙŠØ¡",
    "Ø¨Ø±Ù†Ø§Ù…Ø¬ Ù„Ø§ ÙŠØ¹Ù…Ù„",
    "Ø¸Ù‡ÙˆØ± Ø±Ø³Ø§Ø¦Ù„ Ø®Ø·Ø£",
    "Ù…Ø·Ù„ÙˆØ¨ ØªØ«Ø¨ÙŠØª Ø¨Ø±Ù†Ø§Ù…Ø¬",
  ],
  "Ø§Ù†ØªØ±Ù†Øª": [
    "Ø¨Ø·Ø¡ Ø´Ø¯ÙŠØ¯",
    "Ø§Ù†Ù‚Ø·Ø§Ø¹ Ù…ØªÙƒØ±Ø±",
    "Ø§Ù„Ù€ VPN Ù…Ø´ Ø±Ø§Ø¨Ø·",
    "Ø§Ù„ÙˆØ§ÙŠ ÙØ§ÙŠ Ù„Ø§ ØªØ¸Ù‡Ø±",
  ],
  "ÙƒÙˆÙ„ Ø³Ù†ØªØ±": [
    "Ø§Ù„Ø³Ù…Ø§Ø¹Ø© Ù„Ø§ ØªØ¹Ù…Ù„",
    "Ù…Ø´ÙƒÙ„Ø© ÙÙŠ Ø§Ù„Ù…Ø§ÙŠÙƒ",
    "Ø§Ù„Ø¹Ù…ÙŠÙ„ Ù„Ø§ ÙŠØ³Ù…Ø¹Ù†ÙŠ",
    "Ù…Ø·Ù„ÙˆØ¨ Ø¶Ø¨Ø· Softphone",
  ],
  "Ø§Ù„Ø¯ÙˆÙ…ÙŠÙ† ÙˆØ§Ù„Ù€ AD": [
    "Ù†Ø³ÙŠØª ÙƒÙ„Ù…Ø© Ø§Ù„Ù…Ø±ÙˆØ±",
    "Ø§Ù„Ø­Ø³Ø§Ø¨ Ù…Ù‚ÙÙˆÙ„",
    "Ù…Ø´ÙƒÙ„Ø© ØµÙ„Ø§Ø­ÙŠØ§Øª",
    "Ù„Ø§ ÙŠÙ…ÙƒÙ† Ø§Ù„Ø¯Ø®ÙˆÙ„ Ø¹Ù„Ù‰ Ø§Ù„Ø¬Ù‡Ø§Ø²",
  ],
  "Ø·Ù„Ø¨ Ù‚Ø·Ø¹Ø© ØºÙŠØ§Ø±": [
    "Ø±Ø§Ù…Ø§Øª",
    "Ù‡Ø§Ø±Ø¯ SSD",
    "Ø´Ø§Ø­Ù† Ù„Ø§Ø¨ØªÙˆØ¨",
    "Ø¨Ø·Ø§Ø±ÙŠØ©",
  ],
  "Ø·Ù„Ø¨ Ø¥ÙƒØ³Ø³ÙˆØ§Ø±": [
    "Ù…Ø§ÙˆØ³",
    "ÙƒÙŠØ¨ÙˆØ±Ø¯",
    "Ø³Ù…Ø§Ø¹Ø©",
    "ÙƒØ§Ø¨Ù„ Ø£Ùˆ Ù…Ø­ÙˆÙ„",
  ],
};

const statusStyles: Record<string, string> = {
  open: "border-amber-300/40 bg-amber-500/10 text-amber-100",
  accepted: "border-cyan-300/40 bg-cyan-500/10 text-cyan-100",
  delayed: "border-orange-300/40 bg-orange-500/10 text-orange-100",
  completed: "border-emerald-300/40 bg-emerald-500/10 text-emerald-100",
};

function getAssetIcon(asset: Asset) {
  const text = `${asset.category ?? ""} ${asset.name ?? ""}`.toLowerCase();
  if (text.includes("phone") || text.includes("mobile")) return Smartphone;
  if (text.includes("pc") || text.includes("desktop")) return Monitor;
  if (text.includes("server") || text.includes("cpu")) return Cpu;
  return Laptop;
}

function getOneAsset(value?: Asset | Asset[] | null) {
  return Array.isArray(value) ? value[0] : value;
}

function formatDateTime(value?: string | null, locale = "en-US") {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function localizeSupportText(value: string | null | undefined, language: "ar" | "en") {
  if (!value) return "-";
  if (language === "ar") return value;

  const dictionary: Record<string, string> = {
    "هارد وير": "Hardware",
    "سوفت وير": "Software",
    "انترنت": "Internet",
    "كول سنتر": "Call Center",
    "الدومين والـ AD": "Domain & Active Directory",
    "طلب قطعة غيار": "Spare Part Request",
    "طلب إكسسوار": "Accessory Request",
    "رامات": "RAM Upgrade",
    "هارد SSD": "SSD Drive",
    "شاحن لابتوب": "Laptop Charger",
    "بطارية": "Battery",
    "ماوس": "Mouse",
    "كيبورد": "Keyboard",
    "سماعة": "Headset",
    "كابل أو محول": "Cable or Adapter",
  };

  return dictionary[value] ?? value;
}

function CountdownBadge({ target }: { target: string | null }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!target) return <span>Ø§Ù„Ù…ÙˆØ¹Ø¯ Ø§Ù„Ù…Ø­Ø¯Ø¯ Ù„Ù„Ø­Ù„: Ù„Ù… ÙŠØ­Ø¯Ø¯ Ø¨Ø¹Ø¯</span>;

  const targetTime = new Date(target).getTime();
  if (Number.isNaN(targetTime)) {
    return <span>Ø§Ù„Ù…ÙˆØ¹Ø¯ Ø§Ù„Ù…Ø­Ø¯Ø¯ Ù„Ù„Ø­Ù„: {target}</span>;
  }

  const remaining = Math.max(targetTime - now, 0);
  const hours = Math.floor(remaining / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1000);

  return (
    <span>
      Ø§Ù„Ù…ÙˆØ¹Ø¯ Ø§Ù„Ù…Ø­Ø¯Ø¯ Ù„Ù„Ø­Ù„: {formatDateTime(target)} | Ø§Ù„Ù…ØªØ¨Ù‚ÙŠ:{" "}
      {String(hours).padStart(2, "0")}:{String(minutes).padStart(2, "0")}:
      {String(seconds).padStart(2, "0")}
    </span>
  );
}

export default function SupportPage() {
  const { language } = useLanguage();
  const pathname = usePathname();
  const isAr = language === "ar";
  const isCallCenterEgyPage = pathname.startsWith("/dashboard/call-center-egy");
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [temporaryCustodies, setTemporaryCustodies] = useState<TemporaryCustody[]>(
    []
  );
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deviceType, setDeviceType] = useState(deviceTypes[0].value);
  const [issueType, setIssueType] = useState(issueTypes[0]);
  const [issueDetail, setIssueDetail] = useState(issueDetails[issueTypes[0]][0]);
  const [notes, setNotes] = useState("");
  const [toast, setToast] = useState<Toast>(null);
  const [mobileDialNumber, setMobileDialNumber] = useState("");

  const copy = {
    pageTitle: isCallCenterEgyPage
      ? "Call Center EGY"
      : isAr
      ? "Ù…Ø±ÙƒØ² Ø§Ù„Ø¯Ø¹Ù… Ø§Ù„ÙÙ†ÙŠ ÙˆØ·Ù„Ø¨Ø§Øª Ø§Ù„ØµÙŠØ§Ù†Ø©"
      : "IT Support & Maintenance Requests",
    pageDescription: isCallCenterEgyPage
      ? "Egypt call center workspace using the current internal calling bridge and ticket monitoring layout."
      : isAr
      ? `Ù…Ø±Ø­Ø¨Ø§Ù‹ ${employee?.full_name ?? "Ø¨Ùƒ"}ØŒ Ø§Ø®ØªØ± Ù†ÙˆØ¹ Ø§Ù„Ù…Ø´ÙƒÙ„Ø© ÙˆØ³Ø¬Ù„ Ø·Ù„Ø¨Ùƒ Ù„ÙŠØªÙ… ØªÙˆØ¬ÙŠÙ‡Ù‡ Ø¥Ù„Ù‰ ÙØ±ÙŠÙ‚ Ø§Ù„Ø¯Ø¹Ù… Ø§Ù„ÙÙ†ÙŠ ÙˆÙ…ØªØ§Ø¨Ø¹Ø© Ø­Ø§Ù„Ø© SLA Ù„Ø­Ø¸ÙŠØ§Ù‹.`
      : `Welcome ${employee?.full_name ?? "there"}, choose the issue type and submit your request so the IT team can track the SLA in real time.`,
    operationalState: isAr ? "Ø§Ù„Ø­Ø§Ù„Ø© Ø§Ù„ØªØ´ØºÙŠÙ„ÙŠØ©" : "Operational Status",
    itsmConnected: isAr ? "Ù…ØªØµÙ„ Ø¨Ù…Ù†ØµØ© ITSM" : "Connected to ITSM Platform",
    agentDashboard: isAr ? "Ù„ÙˆØ­Ø© Ø¹Ù…Ù„ÙŠØ§Øª Ø§Ù„Ø¯Ø¹Ù… Ø§Ù„ÙÙ†ÙŠ" : "IT Agent Operations Dashboard",
    allTickets: isAr ? "ÙƒÙ„ ØªØ°Ø§ÙƒØ± Ø§Ù„Ø´Ø±ÙƒØ©" : "All Company Tickets",
    incomingTickets: isAr ? "ØªØ°ÙƒØ±Ø© ÙˆØ§Ø±Ø¯Ø©" : "incoming tickets",
    noTickets: isAr ? "Ù„Ø§ ØªÙˆØ¬Ø¯ ØªØ°Ø§ÙƒØ± ÙˆØ§Ø±Ø¯Ø© Ø­Ø§Ù„ÙŠØ§Ù‹." : "No incoming tickets at the moment.",
    number: isAr ? "Ø±Ù‚Ù…" : "ID",
    employee: isAr ? "Ø§Ù„Ù…ÙˆØ¸Ù" : "Employee",
    device: isAr ? "Ø§Ù„Ø¬Ù‡Ø§Ø²" : "Device",
    issue: isAr ? "Ø§Ù„Ù…Ø´ÙƒÙ„Ø©" : "Issue",
    status: isAr ? "Ø§Ù„Ø­Ø§Ù„Ø©" : "Status",
    requestDate: isAr ? "ØªØ§Ø±ÙŠØ® Ø§Ù„Ø·Ù„Ø¨" : "Request Date",
    action: isAr ? "Ø§Ù„Ø¥Ø¬Ø±Ø§Ø¡" : "Action",
    unknownEmployee: isAr ? "Ù…ÙˆØ¸Ù ØºÙŠØ± Ù…Ø­Ø¯Ø¯" : "Unknown employee",
    noJobTitle: isAr ? "Ø¨Ø¯ÙˆÙ† Ù…Ø³Ù…Ù‰ ÙˆØ¸ÙŠÙÙŠ" : "No job title",
    acceptTicket: isAr ? "Ù‚Ø¨ÙˆÙ„ Ø§Ù„ØªØ°ÙƒØ±Ø©" : "Accept Ticket",
    delay: isAr ? "ØªØ£Ø¬ÙŠÙ„" : "Delay",
    closeAndResolve: isAr ? "Ø¥ØºÙ„Ø§Ù‚ ÙˆØ­Ù„ Ø§Ù„Ø·Ù„Ø¨" : "Close & Resolve",
    closed: isAr ? "Ù…ØºÙ„Ù‚Ø©" : "Closed",
    deleteTicket: isAr ? "حذف" : "Delete",
  };

  const showToast = (type: "success" | "error", message: string) => {
    setToast({ type, message });
    window.setTimeout(() => setToast(null), 3200);
  };

  const isAgentRole = userRole === "admin" || userRole === "it_staff";

  const fetchAgentTickets = useCallback(async () => {
    setIsLoading(true);

    const [ticketsResult, employeesResult] = await Promise.all([
      fetch("/api/it-tickets").then(async (r) => {
        const j = await r.json().catch(() => ({}));
        return r.ok && j.ok
          ? { data: j.tickets as Ticket[], error: null }
          : { data: null, error: { message: j.error || "load failed" } };
      }),
      fetch("/api/employees").then(async (r) => {
        const j = await r.json().catch(() => ({}));
        return r.ok && j.ok
          ? { data: j.employees as Employee[], error: null }
          : { data: null, error: { message: j.error || "load failed" } };
      }),
    ]);

    if (ticketsResult.error) {
      showToast(
        "error",
        "ØªØ¹Ø°Ø± ØªØ­Ù…ÙŠÙ„ ØªØ°Ø§ÙƒØ± Ø§Ù„Ø´Ø±ÙƒØ©. ØªØ£ÙƒØ¯ Ù…Ù† ÙˆØ¬ÙˆØ¯ Ø¬Ø¯ÙˆÙ„ it_tickets ÙÙŠ Supabase."
      );
      setTickets([]);
      setIsLoading(false);
      return;
    }

    const employeesById = new Map(
      ((employeesResult.data as Employee[]) ?? []).map((item) => [item.id, item])
    );

    const enrichedTickets = ((ticketsResult.data as Ticket[]) ?? []).map(
      (ticket) => {
        const ticketEmployee = employeesById.get(Number(ticket.employee_id));

        return {
          ...ticket,
          employee_name: ticketEmployee?.full_name ?? "Ù…ÙˆØ¸Ù ØºÙŠØ± Ù…Ø­Ø¯Ø¯",
          employee_job_title: ticketEmployee?.job_title ?? "Ø¨Ø¯ÙˆÙ† Ù…Ø³Ù…Ù‰ ÙˆØ¸ÙŠÙÙŠ",
        };
      }
    );

    setTickets(enrichedTickets);
    setIsLoading(false);
  }, []);

  const fetchSupportData = useCallback(async (currentEmployeeId: string) => {
    setIsLoading(true);

    const [employeeResult, assetsResult, tempResult, ticketsResult] =
      await Promise.all([
        fetch(`/api/employees?resource=profile&id=${encodeURIComponent(currentEmployeeId)}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.employee, error: j.employee ? null : { message: "not found" } }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
        fetch(`/api/assets?employee_id=${encodeURIComponent(currentEmployeeId)}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.assets as Asset[], error: null }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
        fetch(`/api/custodies?employee_id=${encodeURIComponent(currentEmployeeId)}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.custodies as TemporaryCustody[], error: null }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
        fetch(`/api/it-tickets?employee_id=${encodeURIComponent(currentEmployeeId)}`).then(
          async (r) => {
            const j = await r.json().catch(() => ({}));
            return r.ok && j.ok
              ? { data: j.tickets as Ticket[], error: null }
              : { data: null, error: { message: j.error || "load failed" } };
          },
        ),
      ]);

    if (!employeeResult.error) setEmployee(employeeResult.data as Employee);
    if (!assetsResult.error) setAssets((assetsResult.data as Asset[]) ?? []);
    if (!tempResult.error) {
      setTemporaryCustodies((tempResult.data as TemporaryCustody[]) ?? []);
    }
    if (!ticketsResult.error) setTickets((ticketsResult.data as Ticket[]) ?? []);

    if (ticketsResult.error) {
      showToast(
        "error",
        "ØªØ¹Ø°Ø± ØªØ­Ù…ÙŠÙ„ Ø§Ù„ØªØ°Ø§ÙƒØ±. ØªØ£ÙƒØ¯ Ù…Ù† ÙˆØ¬ÙˆØ¯ Ø¬Ø¯ÙˆÙ„ it_tickets ÙÙŠ Supabase."
      );
    }

    setIsLoading(false);
  }, []);

  const refreshTickets = useCallback(() => {
    if (userRole === "admin" || userRole === "it_staff") {
      void fetchAgentTickets();
      return;
    }

    if (employeeId) {
      void fetchSupportData(employeeId);
    }
  }, [employeeId, fetchAgentTickets, fetchSupportData, userRole]);

  const updateTicket = async (
    ticketId: number,
    payload: Partial<
      Pick<
        Ticket,
        | "status"
        | "assigned_to"
        | "target_resolution_time"
        | "delay_reason"
        | "delay_until"
        | "resolution_report"
      >
    >
  ) => {
    const res = await fetch("/api/it-tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "update", id: ticketId, payload }),
    });
    const j = await res.json().catch(() => ({}));
    const error = res.ok && j.ok ? null : { message: j.error || "update failed" };

    if (error) {
      showToast("error", `ØªØ¹Ø°Ø± ØªØ­Ø¯ÙŠØ« Ø§Ù„ØªØ°ÙƒØ±Ø©: ${error.message}`);
      return;
    }

    showToast("success", "ØªÙ… ØªØ­Ø¯ÙŠØ« Ø­Ø§Ù„Ø© Ø§Ù„ØªØ°ÙƒØ±Ø© Ø¨Ù†Ø¬Ø§Ø­.");
    refreshTickets();
  };

  const handleAcceptTicket = (ticketId: number) => {
    const target = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    void updateTicket(ticketId, {
      status: "accepted",
      assigned_to: "IT Support Engineer",
      target_resolution_time: target,
    });
  };

  const handleDelayTicket = (ticketId: number) => {
    const reason = window.prompt("Ø§ÙƒØªØ¨ Ø³Ø¨Ø¨ ØªØ£Ø¬ÙŠÙ„ Ø§Ù„Ø·Ù„Ø¨")?.trim();
    if (!reason) return;

    const delayUntil = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    void updateTicket(ticketId, {
      status: "delayed",
      delay_reason: reason,
      delay_until: delayUntil,
    });
  };

  const handleCompleteTicket = (ticketId: number) => {
    const report = window.prompt("Ø§ÙƒØªØ¨ ØªÙ‚Ø±ÙŠØ± Ø§Ù„ØµÙŠØ§Ù†Ø© Ø§Ù„Ù†Ù‡Ø§Ø¦ÙŠ")?.trim();
    if (!report) return;

    void updateTicket(ticketId, {
      status: "completed",
      resolution_report: report,
    });
  };

  const handleDeleteTicket = async (ticketId: number) => {
    const confirmed = window.confirm(
      isAr
        ? `هل تريد حذف التذكرة #${ticketId} نهائياً من قاعدة البيانات؟`
        : `Delete ticket #${ticketId} permanently from the database?`,
    );
    if (!confirmed) return;

    try {
      const response = await fetch(`/api/it/tickets/${ticketId}`, { method: "DELETE" });
      const payload = await response.json().catch(() => null);

      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.error || `Delete failed (${response.status})`);
      }

      showToast(
        "success",
        isAr ? `تم حذف التذكرة #${ticketId}.` : `Ticket #${ticketId} deleted.`,
      );
      refreshTickets();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Delete failed";
      showToast("error", message);
    }
  };

  useEffect(() => {
    const storedEmployeeId = localStorage.getItem("employee_id");
    const storedUsername =
      localStorage.getItem("ops_matrix_username")?.toLowerCase().trim() || "";
    const storedRole = localStorage.getItem("user_role");
    const isKnownItUsername = Object.prototype.hasOwnProperty.call(
      itUserProfiles,
      storedUsername,
    );
    const resolvedRole =
      storedRole === "admin"
        ? "admin"
        : isKnownItUsername
          ? "it_staff"
          : storedRole;

    setEmployeeId(storedEmployeeId);
    setUserRole(resolvedRole);

    if (isKnownItUsername && storedRole !== "it_staff" && storedRole !== "admin") {
      localStorage.setItem("user_role", "it_staff");
    }

    if (resolvedRole === "admin" || resolvedRole === "it_staff") {
      void fetchAgentTickets();

      // it_tickets is server-only now (anon revoked); poll instead of realtime.
      const interval = window.setInterval(() => void fetchAgentTickets(), 15000);

      return () => {
        window.clearInterval(interval);
      };
    }

    if (!storedEmployeeId) {
      setIsLoading(false);
      showToast("error", "لا يوجد موظف مسجل للدخول الحالي.");
      return;
    }

    void fetchSupportData(storedEmployeeId);

    // it_tickets is server-only now (anon revoked); poll instead of realtime.
    const interval = window.setInterval(
      () => void fetchSupportData(storedEmployeeId),
      15000,
    );

    return () => {
      window.clearInterval(interval);
    };
  }, [fetchAgentTickets, fetchSupportData]);

  const heldAssets = useMemo(() => {
    const tempAssets = temporaryCustodies
      .map((custody) => getOneAsset(custody.assets))
      .filter(Boolean) as Asset[];

    const byId = new Map<number, Asset>();
    [...assets, ...tempAssets].forEach((asset) => byId.set(asset.id, asset));
    return Array.from(byId.values());
  }, [assets, temporaryCustodies]);

  const activeIssueDetails = issueDetails[issueType] ?? [];

  const handleIssueTypeChange = (nextIssueType: string) => {
    setIssueType(nextIssueType);
    setIssueDetail(issueDetails[nextIssueType]?.[0] ?? "");
  };

  const handleSubmitTicket = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!employeeId) {
      showToast("error", "Ù„Ø§ ÙŠÙ…ÙƒÙ† Ø¥Ù†Ø´Ø§Ø¡ ØªØ°ÙƒØ±Ø© Ø¨Ø¯ÙˆÙ† Ø¨ÙŠØ§Ù†Ø§Øª Ø§Ù„Ù…ÙˆØ¸Ù.");
      return;
    }

    setIsSubmitting(true);

    const res = await fetch("/api/it-tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        payload: {
          employee_id: Number(employeeId),
          device_type: deviceType,
          issue_type: issueType,
          issue_detail: issueDetail,
          notes: notes.trim() || null,
          status: "open",
        },
      }),
    });
    const j = await res.json().catch(() => ({}));
    const error = res.ok && j.ok ? null : { message: j.error || "create failed" };

    setIsSubmitting(false);

    if (error) {
      showToast("error", `ØªØ¹Ø°Ø± Ø¥Ù†Ø´Ø§Ø¡ Ø§Ù„ØªØ°ÙƒØ±Ø©: ${error.message}`);
      return;
    }

    setNotes("");
    showToast("success", "ØªÙ… ØªØ³Ø¬ÙŠÙ„ Ø·Ù„Ø¨ Ø§Ù„Ø¯Ø¹Ù… Ø§Ù„ÙÙ†ÙŠ Ø¨Ù†Ø¬Ø§Ø­.");
    void fetchSupportData(employeeId);
  };

  const handleExternalMobileCall = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanedNumber = mobileDialNumber.replace(/[^\d]/g, "");
    if (!cleanedNumber) {
      showToast("error", "Please enter a valid mobile number.");
      return;
    }

    const routedNumber = `8${cleanedNumber}`;
    window.dispatchEvent(
      new CustomEvent("ops:sip-outbound-call", {
        detail: {
          ext: routedNumber,
          name: `Mobile ${cleanedNumber}`,
        },
      }),
    );
    setMobileDialNumber("");
  };

  return (
    <div className={`space-y-6 ${isAr ? "text-right" : "text-left"}`} dir={isAr ? "rtl" : "ltr"}>
      <section className="glass-panel relative overflow-hidden rounded-3xl p-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgba(34,211,238,0.16),transparent_32%),radial-gradient(circle_at_82%_12%,rgba(168,85,247,0.14),transparent_30%),radial-gradient(circle_at_50%_90%,rgba(16,185,129,0.12),transparent_36%)]" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-cyan-300/30 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
              <Headphones className="h-3.5 w-3.5" />
              {isCallCenterEgyPage ? "Call Center EGY" : "ITSM Support Hub"}
            </p>
            <h1 className="neon-title text-2xl font-bold text-slate-50 sm:text-4xl">
              {copy.pageTitle}
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-200/85">
              {copy.pageDescription}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
            <form
              onSubmit={handleExternalMobileCall}
              className="flex min-h-14 items-center gap-2 rounded-2xl border border-emerald-300/45 bg-slate-950/55 p-2 shadow-[0_0_28px_rgba(16,185,129,0.16)] backdrop-blur-xl"
            >
              <input
                type="text"
                value={mobileDialNumber}
                onChange={(event) => setMobileDialNumber(event.target.value)}
                placeholder="Enter Mobile Number..."
                inputMode="tel"
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-sm font-semibold text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-emerald-300/60 focus:shadow-[0_0_18px_rgba(16,185,129,0.2)]"
              />
              <button
                type="submit"
                className="group inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-300/55 bg-emerald-500/20 px-3 text-sm font-black text-emerald-100 transition hover:-translate-y-0.5 hover:bg-emerald-500/30"
                title="Call mobile number"
              >
                <Phone className="h-4 w-4 transition-transform group-hover:scale-110" />
                Call
              </button>
            </form>

            <div className="rounded-2xl border border-white/10 bg-slate-950/45 p-4 backdrop-blur-xl">
              <p className="text-xs text-slate-400">{copy.operationalState}</p>
              <p className="mt-2 inline-flex items-center gap-2 font-semibold text-emerald-100">
                <Activity className="h-4 w-4" />
                {copy.itsmConnected}
              </p>
            </div>
          </div>
        </div>

      </section>

      {isAgentRole ? (
        <section className="glass-panel rounded-3xl p-5">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="mb-2 inline-flex items-center gap-2 rounded-full border border-violet-300/30 bg-violet-500/10 px-3 py-1 text-xs text-violet-100">
                <ShieldCheck className="h-3.5 w-3.5" />
                IT Agent Operations Dashboard
              </p>
              <h2 className="neon-title text-xl font-semibold text-slate-50">
                  {copy.agentDashboard} - {copy.allTickets}
                </h2>
            </div>
            <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
              {tickets.length} {copy.incomingTickets}
            </span>
          </div>

          {isLoading ? (
            <div className="flex h-56 items-center justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-cyan-300" />
            </div>
          ) : tickets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/35 p-10 text-center text-sm text-slate-300">
              {copy.noTickets}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className={`w-full min-w-[1120px] border-collapse text-sm ${isAr ? "text-right" : "text-left"}`}> 
                <thead>
                  <tr className="border-b border-white/10 bg-white/[0.03] text-xs text-slate-300">
                    <th className="px-5 py-4 font-medium">{copy.number}</th>
                    <th className="px-5 py-4 font-medium">{copy.employee}</th>
                    <th className="px-5 py-4 font-medium">{copy.device}</th>
                    <th className="px-5 py-4 font-medium">{copy.issue}</th>
                    <th className="px-5 py-4 font-medium">{copy.status}</th>
                    <th className="px-5 py-4 font-medium">{copy.requestDate}</th>
                    <th className="px-5 py-4 font-medium">{copy.action}</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket, index) => {
                    const status = ticket.status ?? "open";

                    return (
                      <motion.tr
                        key={ticket.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(index * 0.025, 0.2) }}
                        className="border-b border-white/5 text-slate-200 transition hover:bg-cyan-400/[0.04]"
                      >
                        <td className="px-5 py-4 font-mono text-xs text-cyan-100">
                          #{ticket.id}
                        </td>
                        <td className="px-5 py-4">
                          <p className="font-semibold text-slate-50">
                            {ticket.employee_name ?? copy.unknownEmployee}
                          </p>
                          <p className="mt-1 text-xs text-slate-400">
                            {ticket.employee_job_title ?? copy.noJobTitle}
                          </p>
                        </td>
                        <td className="px-5 py-4 text-slate-300">
                          {ticket.device_type ?? "-"}
                        </td>
                        <td className="px-5 py-4">
                          <p className="font-medium text-slate-100">
                            {localizeSupportText(ticket.issue_type, language)}
                          </p>
                          <p className="mt-1 max-w-xs truncate text-xs text-slate-400">
                            {localizeSupportText(ticket.issue_detail ?? ticket.notes, language)}
                          </p>
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`inline-flex rounded-full border px-3 py-1 text-xs ${
                              statusStyles[status] ?? statusStyles.open
                            }`}
                          >
                            {status}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-xs text-slate-400">
                          {formatDateTime(ticket.created_at, isAr ? "ar-EG" : "en-US")}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex flex-wrap items-center gap-2">
                            {status === "open" && (
                              <button
                                type="button"
                                onClick={() => handleAcceptTicket(ticket.id)}
                                className="rounded-xl border border-cyan-300/35 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-500/20"
                              >
                                {copy.acceptTicket}
                              </button>
                            )}
                            {status !== "completed" && (
                              <button
                                type="button"
                                onClick={() => handleDelayTicket(ticket.id)}
                                className="rounded-xl border border-orange-300/35 bg-orange-500/10 px-3 py-2 text-xs font-semibold text-orange-100 transition hover:bg-orange-500/20"
                              >
                                {copy.delay}
                              </button>
                            )}
                            {status !== "completed" && (
                              <button
                                type="button"
                                onClick={() => handleCompleteTicket(ticket.id)}
                                className="rounded-xl border border-emerald-300/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-100 transition hover:bg-emerald-500/20"
                              >
                                {copy.closeAndResolve}
                              </button>
                            )}
                            {status === "completed" && (
                              <span className="inline-flex items-center gap-1 text-xs text-emerald-200">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {copy.closed}
                              </span>
                            )}
                            {isAgentRole && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteTicket(ticket.id)}
                                className="rounded-xl border border-rose-300/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/20"
                              >
                                {copy.deleteTicket}
                              </button>
                            )}
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <>
      <section className="glass-panel rounded-3xl p-5">
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="neon-title text-xl font-semibold text-slate-50">
                  {copy.agentDashboard} - {copy.allTickets}
                </h2>
          <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-3 py-1 text-xs text-cyan-100">
            {heldAssets.length} Ø£ØµÙ„ Ù…Ø³Ø¬Ù„
          </span>
        </div>

        {isLoading ? (
          <div className="flex h-32 items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-cyan-300" />
          </div>
        ) : heldAssets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/35 p-8 text-center text-sm text-slate-300">
            Ù„Ø§ ØªÙˆØ¬Ø¯ Ø¹Ù‡Ø¯ Ù…Ø³Ø¬Ù„Ø© Ø¹Ù„Ù‰ Ø­Ø³Ø§Ø¨Ùƒ Ø­Ø§Ù„ÙŠØ§Ù‹.
          </div>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-2">
            {heldAssets.map((asset, index) => {
              const Icon = getAssetIcon(asset);

              return (
                <motion.div
                  key={asset.id}
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.06 }}
                  className="min-w-[280px] rounded-3xl border border-white/10 bg-slate-950/45 p-5 shadow-[0_22px_55px_rgba(2,6,23,0.45),0_0_24px_rgba(34,211,238,0.12)] backdrop-blur-2xl"
                >
                  <div className="mb-4 flex items-start justify-between gap-3">
                    <div className="rounded-2xl border border-cyan-300/30 bg-cyan-500/10 p-3 text-cyan-100">
                      <Icon className="h-5 w-5" />
                    </div>
                    <Package className="h-4 w-4 text-slate-500" />
                  </div>
                  <h3 className="truncate font-semibold text-slate-50">
                    {asset.name ?? "Ø£ØµÙ„ ØªÙ‚Ù†ÙŠ"}
                  </h3>
                  <p className="mt-2 text-xs text-slate-400">
                    {asset.category ?? "ØºÙŠØ± Ù…Ø­Ø¯Ø¯"}
                  </p>
                  <div className="mt-4 grid gap-2 text-xs">
                    <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-cyan-100">
                      {asset.asset_tag ?? "Ø¨Ø¯ÙˆÙ† ÙƒÙˆØ¯"}
                    </p>
                    <p className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-slate-300">
                      SN: {asset.serial_number ?? "-"}
                    </p>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </section>

      <section className="glass-panel rounded-3xl p-5">
        <h2 className="neon-title mb-5 text-xl font-semibold text-slate-50">
          ØªØ³Ø¬ÙŠÙ„ Ø·Ù„Ø¨ Ø¯Ø¹Ù… ÙÙ†ÙŠ Ø¬Ø¯ÙŠØ¯
        </h2>

        <form onSubmit={handleSubmitTicket} className="grid gap-4 lg:grid-cols-3">
          <label className="text-sm text-slate-200">
            Ù†ÙˆØ¹ Ø§Ù„Ø¬Ù‡Ø§Ø²
            <select
              value={deviceType}
              onChange={(event) => setDeviceType(event.target.value)}
              className="cyber-input mt-2 w-full rounded-2xl px-3 py-3 text-right"
            >
              {deviceTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm text-slate-200">
            Ù†ÙˆØ¹ Ø§Ù„Ù…Ø´ÙƒÙ„Ø©
            <select
              value={issueType}
              onChange={(event) => handleIssueTypeChange(event.target.value)}
              className="cyber-input mt-2 w-full rounded-2xl px-3 py-3 text-right"
            >
              {issueTypes.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm text-slate-200">
            ØªÙØµÙŠÙ„ Ø§Ù„Ø´ÙƒÙˆÙ‰ Ø§Ù„Ø´Ø§Ø¦Ø¹Ø©
            <select
              value={issueDetail}
              onChange={(event) => setIssueDetail(event.target.value)}
              className="cyber-input mt-2 w-full rounded-2xl px-3 py-3 text-right"
            >
              {activeIssueDetails.map((detail) => (
                <option key={detail} value={detail}>
                  {detail}
                </option>
              ))}
            </select>
          </label>

          <label className="text-sm text-slate-200 lg:col-span-3">
            Ù…Ù„Ø§Ø­Ø¸Ø§Øª Ø¥Ø¶Ø§ÙÙŠØ©
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="cyber-input mt-2 min-h-32 w-full resize-none rounded-2xl px-4 py-3 text-right leading-7"
              placeholder="Ø§ÙƒØªØ¨ Ø£ÙŠ ØªÙØ§ØµÙŠÙ„ Ø¥Ø¶Ø§ÙÙŠØ© ØªØ³Ø§Ø¹Ø¯ ÙØ±ÙŠÙ‚ Ø§Ù„Ø¯Ø¹Ù… Ø¹Ù„Ù‰ Ø§Ù„ØªØ´Ø®ÙŠØµ..."
            />
          </label>

          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={isSubmitting || !employeeId}
              className="rounded-2xl border border-cyan-300/45 bg-cyan-500/15 px-6 py-3 text-sm font-semibold text-cyan-50 shadow-[0_0_28px_rgba(34,211,238,0.2)] transition hover:-translate-y-0.5 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="inline-flex items-center gap-2">
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Ø¥Ø±Ø³Ø§Ù„ Ø·Ù„Ø¨ Ø§Ù„Ø¯Ø¹Ù… Ø§Ù„ÙÙ†ÙŠ
              </span>
            </button>
          </div>
        </form>
      </section>

      <section className="glass-panel rounded-3xl p-5">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="neon-title text-xl font-semibold text-slate-50">
                  {copy.agentDashboard} - {copy.allTickets}
                </h2>
          <span className="rounded-full border border-violet-300/25 bg-violet-500/10 px-3 py-1 text-xs text-violet-100">
            {tickets.length} ØªØ°ÙƒØ±Ø©
          </span>
        </div>

        <div className="space-y-4">
          {tickets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/35 p-8 text-center text-sm text-slate-300">
              Ù„Ø§ ØªÙˆØ¬Ø¯ Ø·Ù„Ø¨Ø§Øª Ø¯Ø¹Ù… ÙÙ†ÙŠ Ù…Ø³Ø¬Ù„Ø© Ø­ØªÙ‰ Ø§Ù„Ø¢Ù†.
            </div>
          ) : (
            tickets.map((ticket, index) => {
              const status = ticket.status ?? "open";

              return (
                <motion.div
                  key={ticket.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(index * 0.04, 0.28) }}
                  className="rounded-3xl border border-white/10 bg-slate-950/45 p-5 shadow-[0_18px_48px_rgba(2,6,23,0.34)] backdrop-blur-2xl"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div>
                      <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300">
                        <MessageSquareText className="h-3.5 w-3.5 text-cyan-300" />
                        #{ticket.id} | {formatDateTime(ticket.created_at)}
                      </div>
                      <h3 className="text-lg font-semibold text-slate-50">
                        {ticket.issue_type} - {ticket.issue_detail}
                      </h3>
                      <p className="mt-2 text-sm text-slate-300">
                        Ù†ÙˆØ¹ Ø§Ù„Ø¬Ù‡Ø§Ø²: {ticket.device_type ?? "-"}
                      </p>
                      {ticket.notes && (
                        <p className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-sm leading-7 text-slate-200">
                          {ticket.notes}
                        </p>
                      )}
                    </div>

                    <span
                      className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs ${
                        statusStyles[status] ?? statusStyles.open
                      }`}
                    >
                      {status === "open" && <Clock3 className="h-3.5 w-3.5" />}
                      {status === "accepted" && (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      {status === "delayed" && (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      )}
                      {status === "completed" && (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      {status}
                    </span>
                  </div>

                  <div className="mt-4 rounded-2xl border border-white/10 bg-slate-900/40 p-4 text-sm">
                    {status === "open" && (
                      <p className="text-amber-100">
                        ðŸŸ¡ Ù‚ÙŠØ¯ Ø§Ù„Ø§Ù†ØªØ¸Ø§Ø± - Ø¬Ø§Ø±ÙŠ ØªØ­ÙˆÙŠÙ„Ù‡Ø§ Ù„Ù…Ù‡Ù†Ø¯Ø³ Ø§Ù„Ø¯Ø¹Ù… Ø§Ù„ÙÙ†ÙŠ
                      </p>
                    )}

                    {status === "accepted" && (
                      <div className="space-y-2 text-cyan-100">
                        <p className="inline-flex animate-pulse items-center gap-2 rounded-full border border-cyan-300/35 bg-cyan-500/10 px-3 py-1">
                          ðŸ”µ ØªÙ… Ø§Ù„Ù‚Ø¨ÙˆÙ„ Ø¨ÙˆØ§Ø³Ø·Ø© Ø§Ù„Ù…Ù‡Ù†Ø¯Ø³:{" "}
                          {ticket.assigned_to ?? "Ù„Ù… ÙŠØ­Ø¯Ø¯ Ø¨Ø¹Ø¯"}
                        </p>
                        <p>
                          <CountdownBadge target={ticket.target_resolution_time} />
                        </p>
                      </div>
                    )}

                    {status === "delayed" && (
                      <div className="space-y-2 text-orange-100">
                        <p className="inline-flex items-center gap-2 rounded-full border border-orange-300/35 bg-orange-500/10 px-3 py-1">
                          ØªÙ… ØªØ£Ø¬ÙŠÙ„ Ø§Ù„Ø·Ù„Ø¨ Ù…Ø¤Ù‚ØªØ§Ù‹ âš ï¸
                        </p>
                        <p>Ø§Ù„Ø³Ø¨Ø¨: {ticket.delay_reason ?? "Ù„Ù… ÙŠØªÙ… ØªØ³Ø¬ÙŠÙ„ Ø§Ù„Ø³Ø¨Ø¨"}</p>
                        <p>
                          Ù…ØªÙˆÙ‚Ø¹ Ø§Ù„Ø­Ù„ Ø¨Ø­Ù„ÙˆÙ„ ØªØ§Ø±ÙŠØ®:{" "}
                          {formatDateTime(ticket.delay_until)}
                        </p>
                      </div>
                    )}

                    {status === "completed" && (
                      <div className="space-y-2 text-emerald-100">
                        <p className="inline-flex items-center gap-2 rounded-full border border-emerald-300/35 bg-emerald-500/10 px-3 py-1">
                          ðŸŸ¢ ØªÙ… Ø­Ù„ Ø§Ù„Ù…Ø´ÙƒÙ„Ø© ÙˆØ¥ØºÙ„Ø§Ù‚ Ø§Ù„ØªØ°ÙƒØ±Ø© Ø¨Ù†Ø¬Ø§Ø­
                        </p>
                        <p>
                          ØªÙ‚Ø±ÙŠØ± Ø§Ù„ØµÙŠØ§Ù†Ø©:{" "}
                          {ticket.resolution_report ?? "Ù„Ù… ÙŠØªÙ… ØªØ³Ø¬ÙŠÙ„ ØªÙ‚Ø±ÙŠØ± Ù†Ù‡Ø§Ø¦ÙŠ"}
                        </p>
                      </div>
                    )}

                    {!["open", "accepted", "delayed", "completed"].includes(
                      status
                    ) && (
                      <p className="text-slate-200">
                        Ø§Ù„Ø­Ø§Ù„Ø© Ø§Ù„Ø­Ø§Ù„ÙŠØ©: {status || "ØºÙŠØ± Ù…Ø­Ø¯Ø¯Ø©"}
                      </p>
                    )}
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      </section>

        </>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            className={`fixed bottom-6 left-6 z-50 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl ${
              toast.type === "success"
                ? "border-emerald-300/40 bg-emerald-500/15 text-emerald-50"
                : "border-red-300/40 bg-red-500/15 text-red-50"
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {toast.type === "success" ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Wrench className="h-4 w-4" />
              )}
              {toast.message}
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}



