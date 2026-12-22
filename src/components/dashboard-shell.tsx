"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  Building2,
  Bell,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  DatabaseZap,
  FileText,
  Headphones,
  Home,
  KeyRound,
  ShieldCheck,
  LogOut,
  MessagesSquare,
  Smartphone,
  Package,
  PhoneCall,
  Search,
  Settings,
  Sparkles,
  Target,
  UserCircle2,
  Users2,
  Wallet,
} from "lucide-react";
import { ReactNode, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { InboundCallReceiver } from "@/components/inbound-call-receiver";
import { BuildWatcher } from "@/components/build-watcher";
import { LanguageSwitcher } from "@/components/language-switcher";
import { useLanguage } from "@/context/LanguageContext";
import { resolveCallCenterAgentProfile } from "@/lib/call-center-agents";
import { itUserProfiles } from "@/lib/it-user-pages";
import { supabase } from "@/lib/supabase";

type DashboardShellProps = {
  children: ReactNode;
};

type NavItem = {
  href: string;
  labelKey: string;
  descriptionKey: string;
  icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
  hoverClass: string;
  iconClass: string;
};

type NavGroup = {
  id: string;
  sectionHref: string;
  title: { ar: string; en: string };
  subtitle: { ar: string; en: string };
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  panelClass: string;
  activePanelClass: string;
  badgeClass: string;
  headerIconClass: string;
  itemHrefs: string[];
};

type HeaderNotification = {
  id: string;
  title: string;
  body: string;
  created_at: string;
};

type ExtensionDirectoryGroup = {
  title: string;
  subtitle: string;
  items: Array<{
    ext: string;
    name: string;
  }>;
};

const itStaffAllowedPaths = [
  "/dashboard",
  "/dashboard/it",
  "/dashboard/it/users",
  "/dashboard/departments",
  "/dashboard/employees",
  "/dashboard/assets",
  "/dashboard/support",
];

const m3002AllowedPaths = [
  ...itStaffAllowedPaths,
  "/dashboard/subscriptions",
  "/dashboard/invoices",
];

/** m_2031 — IT staff: Support (SIP 102), Inventory & Custody, Employees only */
const m2031AllowedPaths = [
  "/dashboard/support",
  "/dashboard/assets",
  "/dashboard/employees",
];

const m5000AllowedPaths = ["/dashboard/call-center-ksa", "/dashboard/agent-desk", "/dashboard/agent-crm", "/dashboard/agent"];
const callCenterEgyOnlyUsernames = ["m_4058", "m_748"];
const callCenterEgyAllowedPaths = ["/dashboard/call-center-egy", "/dashboard/agent-desk", "/dashboard/agent-crm"];
const callCenterCrmManagerUsernames = ["m_518", "dr.nessren", "m_7003", "reem.youssif"];
// m_518 (CRM manager) and dr.nessren (Dr. Nessren, given exactly Hoda's pages on
// 2026-11-19): CRM section only — full admin powers there, but deletes
// require the admin delete password (enforced on the delete APIs).
const callCenterCrmManagerAllowedPaths = [
  // The manager's home is the consolidated Call Center Manager dashboard; the CRM
  // section + Odoo-embed page are hidden (Odoo now lives inside the manager page's
  // "Odoo" tab). The other CRM paths stay reachable (Add-Agents card, deep links)
  // but are not shown as their own nav section.
  "/dashboard/call-center",
  "/dashboard/call-center/manager",
  "/dashboard/crm/call-center-egy-users",
  "/dashboard/crm/call-center-ksa-users",
  "/dashboard/crm/omnichannel-inbox",
  // The old agents page (/dashboard/crm/call-center-agents) is gone from this list
  // since 2026-11-19: agents are managed from the new Agents pane on the manager page.
  "/dashboard/crm/whatsapp-numbers",
  "/dashboard/crm/campaigns",
  // The landline log. A call-centre manager is the person who asks what went
  // out on the line and who answered it, and the page is read-only, so it sits
  // with the rest of their supervision pages rather than behind IT.
  "/dashboard/calls/gateway",
  // Birdie sales target tracker — the manager sets targets, confirms installs,
  // and watches commissions for the Birdie sales agents.
  "/dashboard/birdie-sales-targets",
];

const adminAllowedPaths = [
  "/dashboard",
  "/dashboard/it",
  "/dashboard/it/users",
  "/dashboard/hr",
  "/dashboard/costs",
  "/dashboard/call-center",
  "/dashboard/call-center/manager",
  "/dashboard/birdie-sales-targets",
  "/dashboard/departments",
  "/dashboard/employees",
  "/dashboard/assets",
  "/dashboard/crm",
  "/dashboard/crm/manage",
  "/dashboard/crm/call-center-sim",
  "/dashboard/crm/call-center-egy-users",
  "/dashboard/crm/call-center-ksa-users",
  "/dashboard/agent",
  "/dashboard/agent-desk",
  "/dashboard/agent-crm",
  "/dashboard/call-center-egy",
  "/dashboard/call-center-ksa",
  "/dashboard/call-center-melsya",
  "/dashboard/support",
  "/dashboard/subscriptions",
  "/dashboard/invoices",
  "/dashboard/invoices/service-invoices/hetzner",
  "/dashboard/monitoring",
  "/dashboard/calls/gateway",
  "/dashboard/taskedin-migration",
  "/dashboard/it-access-coordination",
  "/dashboard/admin/users",
  "/dashboard/admin/whatsapp-onboarding",
  "/dashboard/admin/snapchat",
  "/dashboard/admin/messenger",
  "/dashboard/moderation-lines",
];

const extensionDirectoryGroups: ExtensionDirectoryGroup[] = [
  {
    title: "Management & Core Departments",
    subtitle: "Executive and department leadership",
    items: [
      { ext: "101", name: "CEO" },
      { ext: "007", name: "CTO" },
      { ext: "777", name: "CFO" },
      { ext: "510", name: "HR Manager" },
      { ext: "109", name: "Accounting Manager" },
      { ext: "360", name: "IT Manager" },
      { ext: "500", name: "Sanad Manager" },
      { ext: "521", name: "Dr. Nessrin" },
      { ext: "9999", name: "Esraa Emra Ksa" },
      { ext: "350", name: "Esraa Emara" },
      { ext: "342", name: "Ayman Mousa" },
    ],
  },
  {
    title: "Customer Service & Call Center",
    subtitle: "KSA and operations dialing group",
    items: [
      { ext: "10010", name: "Esraa" },
      { ext: "10009", name: "Mariem Mohamed" },
      { ext: "10000", name: "ISLAM RAMADAN" },
      { ext: "10001", name: "Engy Call Center" },
      { ext: "10002", name: "Sayed CallCenter" },
      { ext: "10003", name: "Ahmed CallCenter" },
      { ext: "10004", name: "Kareem Call Center" },
      { ext: "10005", name: "Esraa Mnanger CallCenter" },
      { ext: "10006", name: "Rewan Ahmed" },
      { ext: "10007", name: "Rodaina TaskedIN" },
      { ext: "10008", name: "Mazen Abdel Fatah" },
      { ext: "10011", name: "Noura Ra2ft" },
      { ext: "1420", name: "Islam Bahgat" },
      { ext: "2320", name: "Sayed Mourshdy" },
      { ext: "3000", name: "Amr Roumesh" },
    ],
  },
  {
    title: "Internal Offices",
    subtitle: "Branches, offices, meeting rooms, and teams",
    items: [
      { ext: "99", name: "Reception" },
      { ext: "81", name: "Buffet" },
      { ext: "22", name: "Office Manager" },
      { ext: "88", name: "Rizan HR" },
      { ext: "105", name: "Eslam Birde" },
      { ext: "107", name: "Yara Ahmed" },
      { ext: "135", name: "YasminFadl" },
      { ext: "136", name: "Esaraa Elshafei" },
      { ext: "219", name: "Rania Essam" },
      { ext: "333", name: "Hoda.Asker" },
      { ext: "340", name: "Manar Khalaf" },
      { ext: "341", name: "Sherif Hassan" },
      { ext: "343", name: "Meeting Room" },
      { ext: "349", name: "Yahia Saaed" },
      { ext: "501", name: "Yasser Marghany" },
      { ext: "502", name: "Samar Gamal" },
      { ext: "506", name: "Fady HR" },
      { ext: "555", name: "Yasmin Marketing" },
      { ext: "556", name: "Toqa Marketing" },
      { ext: "557", name: "Mariam Office Manager" },
      { ext: "999", name: "WebRTC Guest" },
    ],
  },
  {
    title: "Service & Test Codes",
    subtitle: "PBX utilities and diagnostic routes",
    items: [
      { ext: "666", name: "Dial System FAX" },
      { ext: "7777", name: "Simulate Incoming Call" },
    ],
  },
];

const internalDirectoryGroupCopy: Record<
  string,
  { ar: { title: string; subtitle: string }; en: { title: string; subtitle: string } }
> = {
  "Management & Core Departments": {
    ar: {
      title: "الإدارة والأقسام الأساسية",
      subtitle: "القيادة التنفيذية ومديرو الأقسام",
    },
    en: {
      title: "Management & Core Departments",
      subtitle: "Executive and department leadership",
    },
  },
  "Customer Service & Call Center": {
    ar: {
      title: "خدمة العملاء ومركز الاتصال",
      subtitle: "مجموعة الاتصال للسعودية والعمليات",
    },
    en: {
      title: "Customer Service & Call Center",
      subtitle: "KSA and operations dialing group",
    },
  },
  "Internal Offices": {
    ar: {
      title: "المكاتب الداخلية",
      subtitle: "الفروع والمكاتب وغرف الاجتماعات والفرق",
    },
    en: {
      title: "Internal Offices",
      subtitle: "Branches, offices, meeting rooms, and teams",
    },
  },
  "Service & Test Codes": {
    ar: {
      title: "أكواد الخدمة والاختبار",
      subtitle: "أدوات المبدّل ومسارات التشخيص",
    },
    en: {
      title: "Service & Test Codes",
      subtitle: "PBX utilities and diagnostic routes",
    },
  },
};

const internalDirectoryModalCopy = {
  ar: {
    badgeDefault: "دليل الاتصال الداخلي — ميجا تراست",
    badgeSanad: "دليل الاتصال الداخلي — سند",
    title: (ext: string) => `اتصال داخلي عبر الخط ${ext}`,
    subtitle: "اختر التحويلة لبدء مكالمة داخلية مباشرة من خط SIP النشط.",
    close: "إغلاق",
    extensions: (count: number) => `${count} تحويلة`,
    extension: (ext: string) => `تحويلة ${ext}`,
    call: "اتصال",
  },
  en: {
    badgeDefault: "Megatrust Internal Directory",
    badgeSanad: "Sanad Internal Directory",
    title: (ext: string) => `Outbound Calls via Extension ${ext}`,
    subtitle: "Select an extension to start a direct internal call from the active SIP line.",
    close: "Close",
    extensions: (count: number) => `${count} extensions`,
    extension: (ext: string) => `Extension ${ext}`,
    call: "Call",
  },
} as const;

const SIP_EXTENSION_BY_USERNAME: Record<string, string> = {
  m_2030: "4444",
  m_2031: "102",
  m_3002: "6666",
  m_5000: "60",
  m_4058: "20",
  m_748: "10010",
  m_518: "518",
  m_4085: "10",
  m_281: "50",
};

function getSessionSipExtension(sessionUsername: string | null) {
  const normalized = sessionUsername?.toLowerCase().trim();
  if (!normalized) return "102";
  return SIP_EXTENSION_BY_USERNAME[normalized] || "102";
}

function isDashboardPathAllowed(pathname: string, allowedPaths: string[]) {
  // Everyone owns their own account page, whatever else they are allowed to see.
  // Granted here rather than appended to each of the seven path lists so that no
  // existing role's permissions are touched.
  if (pathname.startsWith("/dashboard/account")) return true;
  if (pathname === "/dashboard") return allowedPaths.includes("/dashboard");
  return allowedPaths
    .filter((path) => path !== "/dashboard")
    .some((path) => pathname.startsWith(path));
}

function playNotificationTone() {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextClass) return;

    const audioContext = new AudioContextClass();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, audioContext.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(
      1320,
      audioContext.currentTime + 0.12,
    );
    gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.13, audioContext.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.42);

    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + 0.44);
    window.setTimeout(() => void audioContext.close(), 650);
  } catch (error) {
    console.warn("[DashboardShell] Notification sound blocked", error);
  }
}

const navItemsConfig: NavItem[] = [
  {
    href: "/dashboard",
    labelKey: "home",
    descriptionKey: "homeDescription",
    icon: Home,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.2)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/departments",
    labelKey: "departmentsNav",
    descriptionKey: "departmentsDescription",
    icon: Building2,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.2)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/employees",
    labelKey: "employeesNav",
    descriptionKey: "employeesDescription",
    icon: Users2,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.2)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/assets",
    labelKey: "assetsNav",
    descriptionKey: "assetsNavDescription",
    icon: Package,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(0,210,255,0.26)]",
    hoverClass: "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/crm",
    labelKey: "searchNav",
    descriptionKey: "searchDescription",
    icon: Search,
    activeClass:
      "border-blue-300/70 bg-blue-500/15 text-blue-100 shadow-[0_0_28px_rgba(59,130,246,0.3)]",
    hoverClass: "hover:border-blue-300/50 hover:bg-blue-500/10 hover:text-blue-100",
    iconClass: "text-blue-300",
  },
  {
    href: "/dashboard/crm/manage",
    labelKey: "searchNav",
    descriptionKey: "searchDescription",
    icon: Settings,
    activeClass:
      "border-violet-300/70 bg-violet-500/15 text-violet-100 shadow-[0_0_28px_rgba(167,139,250,0.3)]",
    hoverClass:
      "hover:border-violet-300/50 hover:bg-violet-500/10 hover:text-violet-100",
    iconClass: "text-violet-300",
  },
  {
    href: "/dashboard/crm/call-center-sim",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: PhoneCall,
    activeClass:
      "border-sky-300/70 bg-sky-500/15 text-sky-100 shadow-[0_0_28px_rgba(56,189,248,0.28)]",
    hoverClass: "hover:border-sky-300/50 hover:bg-sky-500/10 hover:text-sky-100",
    iconClass: "text-sky-300",
  },
  {
    href: "/dashboard/crm/call-center-egy-users",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: Users2,
    activeClass:
      "border-teal-300/70 bg-teal-500/15 text-teal-100 shadow-[0_0_28px_rgba(45,212,191,0.28)]",
    hoverClass: "hover:border-teal-300/50 hover:bg-teal-500/10 hover:text-teal-100",
    iconClass: "text-teal-300",
  },
  {
    href: "/dashboard/crm/call-center-ksa-users",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: Users2,
    activeClass:
      "border-blue-300/70 bg-blue-500/15 text-blue-100 shadow-[0_0_28px_rgba(59,130,246,0.28)]",
    hoverClass: "hover:border-blue-300/50 hover:bg-blue-500/10 hover:text-blue-100",
    iconClass: "text-blue-300",
  },
  {
    href: "/dashboard/agent",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: PhoneCall,
    activeClass:
      "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.32)]",
    hoverClass:
      "hover:border-emerald-300/50 hover:bg-emerald-500/10 hover:text-emerald-100",
    iconClass: "text-emerald-300",
  },
  {
    href: "/dashboard/birdie-sales-targets",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: Target,
    activeClass:
      "border-violet-300/70 bg-violet-500/15 text-violet-100 shadow-[0_0_28px_rgba(167,139,250,0.3)]",
    hoverClass: "hover:border-violet-300/50 hover:bg-violet-500/10 hover:text-violet-100",
    iconClass: "text-violet-300",
  },
  {
    href: "/dashboard/moderation-lines",
    labelKey: "agentNav",
    descriptionKey: "agentDescription",
    icon: Smartphone,
    activeClass:
      "border-teal-300/70 bg-teal-500/15 text-teal-100 shadow-[0_0_28px_rgba(45,212,191,0.3)]",
    hoverClass: "hover:border-teal-300/50 hover:bg-teal-500/10 hover:text-teal-100",
    iconClass: "text-teal-300",
  },
  {
    href: "/dashboard/support",
    labelKey: "supportNav",
    descriptionKey: "supportDescription",
    icon: Headphones,
    activeClass:
      "border-amber-300/70 bg-amber-500/15 text-amber-100 shadow-[0_0_28px_rgba(251,191,36,0.3)]",
    hoverClass:
      "hover:border-amber-300/50 hover:bg-amber-500/10 hover:text-amber-100",
    iconClass: "text-amber-300",
  },
  {
    href: "/dashboard/subscriptions",
    labelKey: "budgetNav",
    descriptionKey: "budgetDescription",
    icon: Wallet,
    activeClass:
      "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.3)]",
    hoverClass:
      "hover:border-emerald-300/50 hover:bg-emerald-500/10 hover:text-emerald-100",
    iconClass: "text-emerald-300",
  },
  {
    href: "/dashboard/invoices",
    labelKey: "budgetNav",
    descriptionKey: "budgetDescription",
    icon: FileText,
    activeClass:
      "border-amber-300/70 bg-amber-500/15 text-amber-100 shadow-[0_0_28px_rgba(251,191,36,0.3)]",
    hoverClass:
      "hover:border-amber-300/50 hover:bg-amber-500/10 hover:text-amber-100",
    iconClass: "text-amber-300",
  },
  {
    href: "/dashboard/invoices/service-invoices/hetzner",
    labelKey: "budgetNav",
    descriptionKey: "budgetDescription",
    icon: FileText,
    activeClass:
      "border-orange-300/70 bg-orange-500/15 text-orange-100 shadow-[0_0_28px_rgba(251,146,60,0.28)]",
    hoverClass:
      "hover:border-orange-300/50 hover:bg-orange-500/10 hover:text-orange-100",
    iconClass: "text-orange-300",
  },
  {
    href: "/dashboard/monitoring",
    labelKey: "monitoringNav",
    descriptionKey: "monitoringDescription",
    icon: Activity,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.3)]",
    hoverClass:
      "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/taskedin-migration",
    labelKey: "taskedinMigrationNav",
    descriptionKey: "taskedinMigrationDescription",
    icon: DatabaseZap,
    activeClass:
      "border-violet-300/70 bg-violet-500/15 text-violet-100 shadow-[0_0_28px_rgba(167,139,250,0.3)]",
    hoverClass:
      "hover:border-violet-300/50 hover:bg-violet-500/10 hover:text-violet-100",
    iconClass: "text-violet-300",
  },
  {
    href: "/dashboard/it-access-coordination",
    labelKey: "itAccessCoordinationNav",
    descriptionKey: "itAccessCoordinationDescription",
    icon: KeyRound,
    activeClass:
      "border-cyan-300/70 bg-cyan-500/15 text-cyan-100 shadow-[0_0_28px_rgba(34,211,238,0.28)]",
    hoverClass:
      "hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:text-cyan-100",
    iconClass: "text-cyan-300",
  },
  {
    href: "/dashboard/admin/users",
    labelKey: "adminUsersNav",
    descriptionKey: "adminUsersDescription",
    icon: ShieldCheck,
    activeClass:
      "border-amber-300/70 bg-amber-500/15 text-amber-100 shadow-[0_0_28px_rgba(251,191,36,0.3)]",
    hoverClass:
      "hover:border-amber-300/50 hover:bg-amber-500/10 hover:text-amber-100",
    iconClass: "text-amber-300",
  },
  {
    href: "/dashboard/call-center-egy",
    labelKey: "callCenterEgyNav",
    descriptionKey: "callCenterEgyDescription",
    icon: PhoneCall,
    activeClass:
      "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.3)]",
    hoverClass:
      "hover:border-emerald-300/50 hover:bg-emerald-500/10 hover:text-emerald-100",
    iconClass: "text-emerald-300",
  },
  {
    href: "/dashboard/moderation",
    labelKey: "moderationNav",
    descriptionKey: "moderationDescription",
    icon: ShieldCheck,
    activeClass:
      "border-violet-300/70 bg-violet-500/15 text-violet-100 shadow-[0_0_28px_rgba(139,92,246,0.3)]",
    hoverClass:
      "hover:border-violet-300/50 hover:bg-violet-500/10 hover:text-violet-100",
    iconClass: "text-violet-300",
  },
  {
    href: "/dashboard/birdie-support",
    labelKey: "birdieSupportNav",
    descriptionKey: "birdieSupportDescription",
    icon: Headphones,
    activeClass:
      "border-emerald-300/70 bg-emerald-500/15 text-emerald-100 shadow-[0_0_28px_rgba(16,185,129,0.3)]",
    hoverClass:
      "hover:border-emerald-300/50 hover:bg-emerald-500/10 hover:text-emerald-100",
    iconClass: "text-emerald-300",
  },
];

const navGroupsConfig: NavGroup[] = [
  {
    id: "omnichannel",
    sectionHref: "/dashboard/omnichannel",
    title: { ar: "قنوات التواصل", en: "Omnichannel" },
    subtitle: { ar: "واتساب، شات، حملات، مبيعات ودعم", en: "WhatsApp, chat, campaigns, sales & support" },
    icon: MessagesSquare,
    accentClass: "text-teal-300",
    panelClass: "border-teal-300 bg-teal-100/85",
    activePanelClass: "border-teal-400 bg-teal-200/85",
    badgeClass: "border-teal-200 bg-white text-teal-700",
    headerIconClass: "border-teal-200 bg-white text-teal-700",
    itemHrefs: ["/dashboard/moderation", "/dashboard/moderation-lines", "/dashboard/birdie-support"],
  },
  {
    id: "call-center",
    sectionHref: "/dashboard/call-center/manager",
    title: { ar: "كول سنتر", en: "Call Center" },
    subtitle: { ar: "لوحة المدير الموحّدة — كل شيء في مكان واحد", en: "The unified manager dashboard — everything in one place" },
    icon: PhoneCall,
    accentClass: "text-sky-300",
    panelClass: "border-blue-300 bg-blue-100/85",
    activePanelClass: "border-blue-400 bg-blue-200/85",
    badgeClass: "border-blue-200 bg-white text-blue-700",
    headerIconClass: "border-blue-200 bg-white text-blue-700",
    itemHrefs: ["/dashboard/call-center/manager", "/dashboard/birdie-sales-targets"],
  },
  {
    id: "crm",
    sectionHref: "/dashboard/crm",
    title: { ar: "أودو", en: "Odoo" },
    subtitle: { ar: "نظام أودو — CRM، مبيعات، فواتير وتقارير", en: "Odoo — CRM, sales, invoicing & reports" },
    icon: Settings,
    accentClass: "text-indigo-300",
    panelClass: "border-indigo-300 bg-indigo-100/85",
    activePanelClass: "border-indigo-400 bg-indigo-200/85",
    badgeClass: "border-indigo-200 bg-white text-indigo-700",
    headerIconClass: "border-indigo-200 bg-white text-indigo-700",
    itemHrefs: ["/dashboard/crm", "/dashboard/crm/manage"],
  },
  {
    id: "it",
    sectionHref: "/dashboard/it",
    title: { ar: "قسم تكنولوجيا المعلومات", en: "Information Technology" },
    subtitle: { ar: "صلاحيات IT، الدعم، المخازن والعهد", en: "IT access, support, inventory, and custody" },
    icon: KeyRound,
    accentClass: "text-cyan-300",
    panelClass: "border-sky-300 bg-sky-100/85",
    activePanelClass: "border-sky-400 bg-sky-200/85",
    badgeClass: "border-sky-200 bg-white text-sky-700",
    headerIconClass: "border-sky-200 bg-white text-sky-700",
    itemHrefs: [
      "/dashboard",
      "/dashboard/it",
      "/dashboard/it/users",
      "/dashboard/it-access-coordination",
      "/dashboard/support",
      "/dashboard/assets",
      "/dashboard/employees",
      "/dashboard/monitoring",
      "/dashboard/calls/gateway",
      "/dashboard/taskedin-migration",
      "/dashboard/admin/users",
    ],
  },
  {
    id: "hr",
    sectionHref: "/dashboard/hr",
    title: { ar: "قسم الموارد البشرية", en: "Human Resources" },
    subtitle: { ar: "الموظفون والهيكل الإداري", en: "Employees and organization structure" },
    icon: Users2,
    accentClass: "text-rose-300",
    panelClass: "border-rose-300 bg-rose-100/85",
    activePanelClass: "border-rose-400 bg-rose-200/85",
    badgeClass: "border-rose-200 bg-white text-rose-700",
    headerIconClass: "border-rose-200 bg-white text-rose-700",
    itemHrefs: ["/dashboard/employees", "/dashboard/departments"],
  },
  {
    id: "costs",
    sectionHref: "/dashboard/costs",
    title: { ar: "المالية والفواتير", en: "Finance & Billing" },
    subtitle: { ar: "الفواتير الكاملة والتكاليف والموازنات", en: "Invoices, costs and budgets" },
    icon: Wallet,
    accentClass: "text-amber-300",
    panelClass: "border-amber-300 bg-amber-100/85",
    activePanelClass: "border-amber-400 bg-amber-200/85",
    badgeClass: "border-amber-200 bg-white text-amber-700",
    headerIconClass: "border-amber-200 bg-white text-amber-700",
    itemHrefs: [
      "/dashboard/invoices",
      "/dashboard/subscriptions",
      "/dashboard/invoices/service-invoices/hetzner",
    ],
  },
];

const navItemCopy: Record<
  string,
  { ar: { title: string; description: string }; en: { title: string; description: string } }
> = {
  "/dashboard": {
    ar: { title: "صفحات قسم IT حسب اليوزر", description: "بوابة تشغيل IT والصفحات المتاحة حسب اسم المستخدم" },
    en: { title: "IT Pages by Username", description: "IT operating pages filtered by the signed-in user" },
  },
  "/dashboard/it": {
    ar: { title: "قسم IT", description: "بوابة قسم تكنولوجيا المعلومات" },
    en: { title: "IT Workspace", description: "Information Technology workspace gateway" },
  },
  "/dashboard/it-access-coordination": {
    ar: { title: "صلاحيات IT", description: "تنسيق كلمات المرور والصلاحيات لفريق تكنولوجيا المعلومات" },
    en: { title: "IT Access Coordination", description: "Credential and permission coordination for IT" },
  },
  "/dashboard/support": {
    ar: { title: "IT SUPPORT", description: "تذاكر الدعم الفني وتوزيع المهام" },
    en: { title: "IT Support", description: "Support tickets and task routing" },
  },
  "/dashboard/assets": {
    ar: { title: "المخازن والعهد", description: "إدارة المخازن والأصول والعهد المسلمة" },
    en: { title: "Inventory & Custody", description: "Warehouses, assets, and custody handovers" },
  },
  "/dashboard/monitoring": {
    ar: { title: "المراقبة الحية", description: "متابعة الخدمات والبنية التحتية" },
    en: { title: "Live Monitoring", description: "Infrastructure and service health" },
  },
  "/dashboard/calls/gateway": {
    ar: { title: "سجل الخطوط الأرضية", description: "كل مكالمة صادرة وواردة على الجيتواى" },
    en: { title: "Landline Call Log", description: "Every inbound and outbound call on the gateway" },
  },
  "/dashboard/birdie-sales-targets": {
    ar: { title: "تارجت مبيعات بيردي", description: "تحديد التارجت وتأكيد التركيب ومتابعة العمولات" },
    en: { title: "Birdie Sales Targets", description: "Set targets, confirm installs, track commissions" },
  },
  "/dashboard/moderation-lines": {
    ar: { title: "خطوط واتساب المودريشن", description: "تجهيز وربط خطوط المودريشن الجديدة مع الحماية" },
    en: { title: "Moderation WhatsApp Lines", description: "Provision and link the new moderation lines with warm-up" },
  },
  "/dashboard/taskedin-migration": {
    ar: { title: "ترحيل Taskedin", description: "تدقيق وترحيل بيانات التشغيل القديمة" },
    en: { title: "Taskedin Migration", description: "Legacy operations data migration" },
  },
  "/dashboard/employees": {
    ar: { title: "الموظفون", description: "إدارة بيانات الموظفين وحساباتهم" },
    en: { title: "Employees", description: "Employee records and accounts" },
  },
  "/dashboard/departments": {
    ar: { title: "الإدارات", description: "الهيكل الإداري وربط الموظفين بالأقسام" },
    en: { title: "Departments", description: "Organization structure and department mapping" },
  },
  "/dashboard/invoices": {
    ar: { title: "صفحات الفواتير كاملة", description: "كل حسابات الفواتير والخدمات الشهرية" },
    en: { title: "Full Invoice Pages", description: "All billing accounts and monthly service invoices" },
  },
  "/dashboard/subscriptions": {
    ar: { title: "تكاليف شاملة", description: "متابعة الاشتراكات والتكاليف الدورية" },
    en: { title: "Total Costs", description: "Recurring subscriptions and cost overview" },
  },
  "/dashboard/invoices/service-invoices/hetzner": {
    ar: { title: "فاتورة Hetzner", description: "إدارة فاتورة Hetzner التفصيلية" },
    en: { title: "Hetzner Invoice", description: "Detailed Hetzner invoice workspace" },
  },
  "/dashboard/call-center-egy": {
    ar: { title: "كول سنتر مصر - سند", description: "صفحات سند حسب اليوزرنيم وسجل المكالمات" },
    en: { title: "Egypt Call Center - Sanad", description: "Sanad workspace by username with call history" },
  },
  "/dashboard/agent": {
    ar: { title: "كول سنتر السعودية - بيردي", description: "صفحات بيردي حسب اليوزرنيم والمتابعات" },
    en: { title: "KSA Call Center - Birdie", description: "Birdie workspace by username and follow-up" },
  },
  "/dashboard/crm": {
    ar: { title: "بوابة CRM", description: "مدخل التحكم في CRM والكول سنتر" },
    en: { title: "CRM Gateway", description: "CRM and call-center command gateway" },
  },
  "/dashboard/moderation": {
    ar: { title: "الموديريشن", description: "بيع بيردي وميليسا عبر الواتساب بدون مكالمات" },
    en: { title: "Moderation", description: "Sell Birdie & Melsya over WhatsApp (no calls)" },
  },
  "/dashboard/birdie-support": {
    ar: { title: "الدعم الفني — بيردي", description: "محادثات الدعم على الرقم السعودي المخصص" },
    en: { title: "Birdie Tech Support", description: "Support chats on the dedicated Saudi number" },
  },
  "/dashboard/crm/manage": {
    ar: { title: "تحكم كامل في CRM", description: "إدارة الحسابات والعملاء والفرص داخل SuiteCRM" },
    en: { title: "Full CRM Control", description: "Accounts, contacts, leads, and opportunities" },
  },
  "/dashboard/crm/call-center-egy-users": {
    ar: { title: "يوزرات كول سنتر مصر سند", description: "تحكم وعرض بيانات وكلاء سند" },
    en: { title: "Sanad Egypt Users", description: "Control and view Sanad agent data" },
  },
  "/dashboard/crm/call-center-ksa-users": {
    ar: { title: "يوزرات كول سنتر السعودية بيردي", description: "تحكم وعرض بيانات وكلاء بيردي السعودية" },
    en: { title: "Birdie KSA Users", description: "Control and view Birdie agent data" },
  },
  "/dashboard/crm/call-center-sim": {
    ar: { title: "تحكم خطوط الكول سنتر", description: "إدارة خطوط مصر والسعودية والباكدجات" },
    en: { title: "Call Center SIM Control", description: "Egypt and KSA lines and packages" },
  },
  "/dashboard/admin/users": {
    ar: { title: "إدارة المستخدمين", description: "الصلاحيات والإنشاء والإيقاف المؤقت — للأدمن فقط" },
    en: { title: "User Management", description: "Permissions, creation, and suspension — admin only" },
  },
};

export default function DashboardShell({ children }: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { t, language } = useLanguage();
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [sessionUsername, setSessionUsername] = useState<string | null>(null);
  const [dbAllowedPaths, setDbAllowedPaths] = useState<string[]>([]);
  const [displayName, setDisplayName] = useState("MegaMatrix User");
  const [displayTitle, setDisplayTitle] = useState("Ops Session");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  // Connected/offline read of the support line's own WhatsApp instance
  // (birdie_support_2) — polled only on its own page, null while unknown.
  const [supportLineConnected, setSupportLineConnected] = useState<boolean | null>(null);
  const [notifications, setNotifications] = useState<HeaderNotification[]>([]);
  const [unreadNotificationIds, setUnreadNotificationIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isOutboundDirectoryOpen, setIsOutboundDirectoryOpen] = useState(false);
  // Collapsible left sidebar — reclaims the horizontal space it eats on wide screens.
  // Applies to every account that uses the shell; the choice is remembered per browser.
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  // The two personal MegaChat pages (see isPersonalMegaChatPage) start with this
  // sidebar hidden so the redesign gets the whole screen; the arrow still opens
  // it, for this visit only, and the remembered choice above is left alone.
  const [isPersonalSidebarOpen, setIsPersonalSidebarOpen] = useState(false);
  const hasLoadedNotificationsRef = useRef(false);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const isAdminUser = userRole === "admin";

  useEffect(() => {
    const hasSession = localStorage.getItem("ops_matrix_auth") === "true";
    const storedRole = localStorage.getItem("user_role");
    const storedEmployeeId = localStorage.getItem("employee_id");
    const storedUsername =
      localStorage.getItem("ops_matrix_username")?.toLowerCase().trim() || null;

    if (!hasSession) {
      router.push("/login");
      return;
    }

    setUserRole(storedRole);
    setEmployeeId(storedEmployeeId);
    setSessionUsername(storedUsername);
    // DB-driven allowed paths (set at login from call_center_agents). Lets new
    // agents get their pages automatically without editing the hardcoded lists.
    try {
      const stored = localStorage.getItem("ops_matrix_allowed_paths");
      setDbAllowedPaths(stored ? (JSON.parse(stored) as string[]) : []);
    } catch {
      setDbAllowedPaths([]);
    }
    setIsAuthorized(true);
  }, [router]);

  const isKnownItUsername = Boolean(
    sessionUsername &&
      Object.prototype.hasOwnProperty.call(itUserProfiles, sessionUsername),
  );
  const effectiveUserRole =
    !isAdminUser && isKnownItUsername && userRole !== "admin" ? "it_staff" : userRole;
  const isM5000AgentUser = !isAdminUser && sessionUsername === "m_5000";
  const isCallCenterEgyOnlyUser = Boolean(
    !isAdminUser && sessionUsername && callCenterEgyOnlyUsernames.includes(sessionUsername),
  );
  const isCallCenterCrmManagerUser = Boolean(
    !isAdminUser && sessionUsername && callCenterCrmManagerUsernames.includes(sessionUsername),
  );
  const isM2031ItUser = !isAdminUser && sessionUsername === "m_2031";
  // A DB-registered agent whose paths come from call_center_agents (not hardcoded).
  const isDbAgent = !isAdminUser && dbAllowedPaths.length > 0;
  const hardcodedAllowedPaths = isAdminUser
    ? adminAllowedPaths
    : isCallCenterCrmManagerUser
    ? callCenterCrmManagerAllowedPaths
    : isM5000AgentUser
    ? m5000AllowedPaths
    : isCallCenterEgyOnlyUser
      ? callCenterEgyAllowedPaths
    : isM2031ItUser
      ? m2031AllowedPaths
    : effectiveUserRole === "it_staff" && sessionUsername === "m_3002"
      ? m3002AllowedPaths
      : effectiveUserRole === "it_staff"
        ? itStaffAllowedPaths
        : [];
  // The Moderation WhatsApp Lines page is for Reem Youssif and Dr. Nessren only
  // (the API gate, canManageModerationLines, is the same). It is not given to the
  // other CRM managers (Hoda, m_7003), so it is added per-username here rather than
  // to the shared manager list. The admin already has it via adminAllowedPaths.
  const moderationLinesPaths =
    sessionUsername === "reem.youssif" || sessionUsername === "dr.nessren" ? ["/dashboard/moderation-lines"] : [];
  // Merge hardcoded + DB paths (DB paths let newly-onboarded agents in).
  const currentAllowedPaths = Array.from(
    new Set([...hardcodedAllowedPaths, ...moderationLinesPaths, ...(isAdminUser ? [] : dbAllowedPaths)]),
  );

  useEffect(() => {
    if (!isAuthorized || !isKnownItUsername) return;
    if (localStorage.getItem("user_role") === "it_staff") return;
    localStorage.setItem("user_role", "it_staff");
    setUserRole("it_staff");
  }, [isAuthorized, isKnownItUsername]);

  useEffect(() => {
    if (!isAuthorized || !isM5000AgentUser) return;

    if (!isDashboardPathAllowed(pathname, m5000AllowedPaths)) {
      router.replace("/dashboard/call-center-ksa");
    }
  }, [isAuthorized, isM5000AgentUser, pathname, router]);

  useEffect(() => {
    if (!isAuthorized || !isCallCenterEgyOnlyUser) return;

    if (!isDashboardPathAllowed(pathname, callCenterEgyAllowedPaths)) {
      router.replace("/dashboard/call-center-egy");
    }
  }, [isAuthorized, isCallCenterEgyOnlyUser, pathname, router]);

  useEffect(() => {
    if (!isAuthorized || !isCallCenterCrmManagerUser) return;

    if (!isDashboardPathAllowed(pathname, callCenterCrmManagerAllowedPaths)) {
      router.replace("/dashboard/call-center/manager");
    }
  }, [isAuthorized, isCallCenterCrmManagerUser, pathname, router]);

  // DB-registered agents: enforce their own allowed paths from call_center_agents.
  useEffect(() => {
    if (!isAuthorized || !isDbAgent || !currentAllowedPaths.length) return;
    if (pathname === "/" || !isDashboardPathAllowed(pathname, currentAllowedPaths)) {
      router.replace(currentAllowedPaths[0]);
    }
  }, [isAuthorized, isDbAgent, currentAllowedPaths, pathname, router]);

  useEffect(() => {
    if (
      !isAuthorized ||
      effectiveUserRole !== "employee" ||
      isKnownItUsername ||
      isM5000AgentUser ||
      isCallCenterEgyOnlyUser ||
      isCallCenterCrmManagerUser ||
      isDbAgent
    ) return;

    if (pathname !== "/dashboard/support") {
      router.replace("/dashboard/support");
    }
  }, [
    effectiveUserRole,
    isAuthorized,
    isCallCenterCrmManagerUser,
    isCallCenterEgyOnlyUser,
    isDbAgent,
    isKnownItUsername,
    isM5000AgentUser,
    pathname,
    router,
  ]);

  useEffect(() => {
    if (
      !isAuthorized ||
      effectiveUserRole !== "it_staff" ||
      isM5000AgentUser ||
      isCallCenterEgyOnlyUser ||
      isCallCenterCrmManagerUser
    ) return;

    if (
      pathname === "/" ||
      !isDashboardPathAllowed(pathname, currentAllowedPaths)
    ) {
      router.replace(currentAllowedPaths[0] || "/dashboard/it");
    }
  }, [
    currentAllowedPaths,
    effectiveUserRole,
    isAuthorized,
    isCallCenterCrmManagerUser,
    isCallCenterEgyOnlyUser,
    isM5000AgentUser,
    pathname,
    router,
  ]);

  useEffect(() => {
    if (!isAuthorized || effectiveUserRole !== "it_staff") return;
    if (pathname.startsWith("/dashboard/support") || pathname.startsWith("/dashboard/call-center-egy")) return;

    const refreshTimer = window.setInterval(() => {
      router.refresh();
    }, 5000);

    return () => window.clearInterval(refreshTimer);
  }, [effectiveUserRole, isAuthorized, pathname, router]);

  useEffect(() => {
    if (!isNotificationsOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        notificationsRef.current &&
        !notificationsRef.current.contains(event.target as Node)
      ) {
        setIsNotificationsOpen(false);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isNotificationsOpen]);

  useEffect(() => {
    if (!isAuthorized) return;

    if (userRole === "admin") {
      setDisplayName("MegaMatrix Admin");
      setDisplayTitle("System Administrator");
      return;
    }

    if (!employeeId) {
      setDisplayName("MegaMatrix User");
      setDisplayTitle(userRole === "it_staff" ? "IT Department" : "Employee");
      return;
    }

    let isMounted = true;

    const fetchEmployeeIdentity = async () => {
      let data: { full_name?: string | null; job_title?: string | null; username?: string | null; avatar_url?: string | null } | null = null;
      let error: { message?: string } | null = null;
      try {
        const res = await fetch(`/api/employees?resource=profile&id=${encodeURIComponent(String(employeeId))}`);
        const payload = await res.json().catch(() => null);
        if (res.ok && payload?.ok) data = payload.employee;
        else error = { message: payload?.error || "load failed" };
      } catch (e) {
        error = { message: e instanceof Error ? e.message : "load failed" };
      }

      if (!isMounted) return;

      if (error || !data) {
        setDisplayName("MegaMatrix User");
        setDisplayTitle(userRole === "it_staff" ? "IT Department" : "Employee");
        setAvatarUrl(null);
        return;
      }

      // Reem Youssif asked to show the short Latin name ("Reem Youssif") in the
      // header and the sidebar footer instead of her long Arabic full name. Keyed
      // on her username so it changes for nobody else; both spots read this value.
      const shortName =
        data.username?.toLowerCase().trim() === "reem.youssif"
          ? "Reem Youssif"
          : data.full_name || "MegaMatrix User";
      setDisplayName(shortName);
      setDisplayTitle(data.job_title || (userRole === "it_staff" ? "IT Department" : "Employee"));
      setAvatarUrl(
        (data as { avatar_url?: string | null }).avatar_url || null,
      );
      localStorage.setItem("ops_matrix_display_name", shortName);
      localStorage.setItem(
        "ops_matrix_display_title",
        data.job_title || (userRole === "it_staff" ? "IT Department" : "Employee"),
      );

      const username = data.username?.toLowerCase().trim();
      const mappedSipExtension = username ? SIP_EXTENSION_BY_USERNAME[username] : "";
      const callCenterProfile = resolveCallCenterAgentProfile({
        username,
        displayName: data.full_name,
        extension: mappedSipExtension,
      });

      if (username) {
        localStorage.setItem("ops_matrix_username", username);
        setSessionUsername(username);
      }
      if (mappedSipExtension) {
        localStorage.setItem("ops_matrix_sip_extension", mappedSipExtension);
        localStorage.setItem("it_webrtc_inbound_extension", mappedSipExtension);
      }
      if (callCenterProfile.suiteCrmUserId) {
        localStorage.setItem("ops_matrix_suitecrm_user_id", callCenterProfile.suiteCrmUserId);
      }
      if (callCenterProfile.extension) {
        localStorage.setItem("ops_matrix_cloud_extension", callCenterProfile.extension);
      }
    };

    void fetchEmployeeIdentity();

    return () => {
      isMounted = false;
    };
  }, [employeeId, isAuthorized, userRole]);

  useEffect(() => {
    if (!isAuthorized || !isAdminUser) {
      if (!isAdminUser) {
        setNotifications([]);
        setUnreadNotificationIds(new Set());
      }
      return;
    }

    const notificationKey = `ops_matrix_read_notifications_admin_${employeeId || "admin"}`;
    const getReadIds = () => {
      try {
        return new Set<string>(JSON.parse(localStorage.getItem(notificationKey) || "[]"));
      } catch {
        return new Set<string>();
      }
    };

    type ActivityRow = {
      id: string;
      actor_username?: string | null;
      actor_display_name?: string | null;
      summary_ar?: string | null;
      summary_en?: string | null;
      created_at?: string | null;
      entity_type?: string | null;
    };

    type ApprovedDisbursement = {
      id: string;
      applicant_name?: string | null;
      amount_number?: number | string | null;
      created_at?: string | null;
    };

    const refreshNotifications = async (playSound = false) => {
      const [activityResult, disbursementResult] = await Promise.all([
        fetch("/api/admin/activity?limit=40", { cache: "no-store" })
          .then(async (response) => {
            const payload = await response.json().catch(() => null);
            if (!response.ok || !payload?.ok) return [] as ActivityRow[];
            return (payload.notifications ?? []) as ActivityRow[];
          })
          .catch(() => [] as ActivityRow[]),
        fetch("/api/disbursements?resource=approved&limit=20", { cache: "no-store" })
          .then(async (response) => {
            const payload = await response.json().catch(() => null);
            return response.ok && payload?.ok
              ? { data: payload.requests as ApprovedDisbursement[], error: null }
              : { data: null, error: { message: payload?.error || "load failed" } };
          })
          .catch((error) => ({ data: null, error })),
      ]);

      if (disbursementResult.error) {
        console.warn("[DashboardShell] Unable to load disbursement notifications", disbursementResult.error);
      }

      const activityNotifications: HeaderNotification[] = activityResult.map((item) => ({
        id: `activity-${item.id}`,
        title:
          language === "ar"
            ? `نشاط ${item.actor_display_name || item.actor_username || "m_2031"}`
            : `Activity by ${item.actor_display_name || item.actor_username || "m_2031"}`,
        body:
          language === "ar"
            ? item.summary_ar || "تم تسجيل نشاط جديد"
            : item.summary_en || "A new activity was logged",
        created_at: item.created_at || new Date().toISOString(),
      }));

      const disbursementNotifications: HeaderNotification[] = (disbursementResult.data ?? []).map(
        (request: ApprovedDisbursement) => ({
          id: `disbursement-${request.id}`,
          title:
            language === "ar"
              ? "تمت الموافقة على طلب صرف"
              : "Disbursement request approved",
          body:
            language === "ar"
              ? `${request.applicant_name || "طلب صرف"} - ${Number(request.amount_number || 0).toLocaleString("ar-EG")} ج.م`
              : `${request.applicant_name || "Disbursement"} - EGP ${Number(request.amount_number || 0).toLocaleString("en-US")}`,
          created_at: request.created_at || new Date().toISOString(),
        }),
      );

      const nextNotifications = [...activityNotifications, ...disbursementNotifications].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );

      const readIds = getReadIds();
      const nextUnread = new Set(
        nextNotifications
          .map((notification) => notification.id)
          .filter((id) => !readIds.has(id)),
      );

      setNotifications(nextNotifications);
      setUnreadNotificationIds((previousUnread) => {
        if (
          playSound &&
          hasLoadedNotificationsRef.current &&
          nextUnread.size > previousUnread.size
        ) {
          playNotificationTone();
        }
        return nextUnread;
      });
      hasLoadedNotificationsRef.current = true;
    };

    void refreshNotifications(false);

    // admin_activity_notifications and disbursement_requests are locked (no anon
    // grants), so a browser realtime subscription can no longer read them. The 15s
    // poll against the authenticated /api/admin/activity + /api/disbursements routes
    // is the source of truth now.
    const pollTimer = window.setInterval(() => {
      void refreshNotifications(true);
    }, 15000);

    return () => {
      window.clearInterval(pollTimer);
    };
  }, [employeeId, isAdminUser, isAuthorized, language]);

  useEffect(() => {
    const openOutboundDirectory = () => setIsOutboundDirectoryOpen(true);
    window.addEventListener("ops:open-outbound-directory", openOutboundDirectory);
    return () => {
      window.removeEventListener("ops:open-outbound-directory", openOutboundDirectory);
    };
  }, []);

  useEffect(() => {
    try {
      setIsSidebarCollapsed(localStorage.getItem("ops_sidebar_collapsed") === "true");
    } catch {
      /* ignore storage errors */
    }
  }, []);

  // Support agents asked to see whether the new support line (birdie_support_2)
  // is actually linked — reuses the same Evolution status read the WhatsApp
  // Numbers admin page uses, scoped to this one page so no other agent pays for it.
  useEffect(() => {
    if (!pathname.startsWith("/dashboard/birdie-support")) return;
    let cancelled = false;
    const checkSupportLine = () => {
      fetch("/api/whatsapp/evolution/qr?instance=birdie_support_2", { cache: "no-store" })
        .then((response) => response.json().catch(() => null))
        .then((payload) => {
          if (cancelled) return;
          setSupportLineConnected(typeof payload?.connected === "boolean" ? payload.connected : null);
        })
        .catch(() => {
          if (!cancelled) setSupportLineConnected(null);
        });
    };
    checkSupportLine();
    const timer = window.setInterval(checkSupportLine, 45000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pathname]);

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("ops_sidebar_collapsed", String(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  };

  if (!isAuthorized) return null;
  if (
    isCallCenterEgyOnlyUser &&
    !isDashboardPathAllowed(pathname, callCenterEgyAllowedPaths)
  ) {
    return null;
  }
  if (
    isM5000AgentUser &&
    !isDashboardPathAllowed(pathname, m5000AllowedPaths)
  ) {
    return null;
  }
  if (
    effectiveUserRole === "employee" &&
    !isKnownItUsername &&
    !isM5000AgentUser &&
    !isCallCenterEgyOnlyUser &&
    !isCallCenterCrmManagerUser &&
    !isDbAgent && // DB-registered agents (moderation / call-center) use their own paths
    pathname !== "/dashboard/support"
  ) {
    return null;
  }
  if (
    effectiveUserRole === "it_staff" &&
    !isM5000AgentUser &&
    !isCallCenterCrmManagerUser &&
    (pathname === "/" ||
      !isDashboardPathAllowed(pathname, currentAllowedPaths))
  ) {
    return null;
  }

  const visibleNavItems =
    isAdminUser
      ? navItemsConfig
      : isCallCenterCrmManagerUser
      ? navItemsConfig.filter((item) => currentAllowedPaths.includes(item.href))
      : isCallCenterEgyOnlyUser
      ? navItemsConfig.filter((item) => item.href === "/dashboard/call-center-egy")
      : isM5000AgentUser
      ? navItemsConfig.filter((item) => item.href === "/dashboard/agent")
      : isDbAgent
      ? navItemsConfig.filter((item) => currentAllowedPaths.includes(item.href))
      : effectiveUserRole === "employee"
      ? navItemsConfig.filter((item) => item.href === "/dashboard/support")
      : effectiveUserRole === "it_staff"
        ? navItemsConfig.filter((item) => currentAllowedPaths.includes(item.href))
      : navItemsConfig;
  const visibleNavItemByHref = new Map(visibleNavItems.map((item) => [item.href, item]));
  const visibleNavGroups = navGroupsConfig
    .map((group) => ({
      ...group,
      items: group.itemHrefs
        .map((href) => visibleNavItemByHref.get(href))
        .filter((item): item is NavItem => Boolean(item)),
    }))
    .filter((group) => group.items.length > 0);

  /** m_2031: show only the 3 page links — hide IT / HR group cards */
  const m2031NavLinks = isM2031ItUser
    ? (["/dashboard/support", "/dashboard/assets", "/dashboard/employees"] as const)
        .map((href) => visibleNavItemByHref.get(href))
        .filter((item): item is NavItem => Boolean(item))
    : [];

  const getNavItemTitle = (item: NavItem) =>
    navItemCopy[item.href]?.[language]?.title ||
    (t[item.labelKey as keyof typeof t] as string);

  const getNavItemDescription = (item: NavItem) =>
    navItemCopy[item.href]?.[language]?.description ||
    (t[item.descriptionKey as keyof typeof t] as string);

  // Sanad (Egypt charity) is the ONLY teal/Sanad-branded workspace. The KSA and
  // Melsya sales call centers — and the shared agent pages (desk/crm) — are all
  // non-Sanad and take the Birdie (blue) branding, so a sales agent never sees
  // "Sanad" in their header/sidebar.
  const isCallCenterEgyPage = pathname.startsWith("/dashboard/call-center-egy");
  const isBirdieAgentPage =
    pathname.startsWith("/dashboard/call-center-ksa") ||
    pathname.startsWith("/dashboard/call-center-melsya") ||
    pathname.startsWith("/dashboard/agent");
  const isLightWorkspacePage = isCallCenterEgyPage || isBirdieAgentPage;
  // The redesigned MegaChat workspace (Birdie/Melsya agents + Technical
  // Support) wants the full viewport, not the dashboard's usual padded,
  // width-capped content column — every other page keeps that untouched.
  // 2026-11-19: the call-center manager (m_518) and the campaign monitor
  // (m_44077) moved to the same redesigned MegaChat workspace on their own pages,
  // so those two pages take the same chrome: full-bleed content and the MegaChat
  // header. Keyed to the username AND the page (the manager list also holds
  // m_7003, and their other pages keep the usual look).
  const isHudaMegaChatPage =
    ((sessionUsername === "m_518" || sessionUsername === "dr.nessren" || sessionUsername === "reem.youssif") &&
      pathname.startsWith("/dashboard/call-center/manager")) ||
    // Asmaa Ahmed (operations & specialists manager, 2026-11-24): her one page, the
    // customer archive, on the same MegaChat chrome.
    (sessionUsername === "asmaa.ahmed" && pathname.startsWith("/dashboard/customer-archive"));
  const isToqaMegaChatPage =
    sessionUsername === "m_44077" && pathname.startsWith("/dashboard/crm/omnichannel-inbox");
  const isPersonalMegaChatPage = isHudaMegaChatPage || isToqaMegaChatPage;
  const isMegaChatFullBleedPage =
    pathname.startsWith("/dashboard/agent-desk") ||
    pathname.startsWith("/dashboard/birdie-support") ||
    isPersonalMegaChatPage;
  // The header's white card (the agents' look) on those two pages as well, without
  // turning on isLightWorkspacePage itself: that one also brings the Sanad teal
  // background and renames the internal directory.
  const isLightHeader = isLightWorkspacePage || isPersonalMegaChatPage;
  const isShellSidebarHidden = isPersonalMegaChatPage ? !isPersonalSidebarOpen : isSidebarCollapsed;
  const onToggleShellSidebar = isPersonalMegaChatPage
    ? () => setIsPersonalSidebarOpen((open) => !open)
    : toggleSidebar;

  const workspaceMainClass = isCallCenterEgyPage
    ? "overflow-x-hidden bg-gradient-to-br from-sky-50 via-white to-orange-50 text-slate-800"
    : isBirdieAgentPage
      ? "overflow-x-hidden bg-[#f5f7fb] text-slate-800"
      : "overflow-x-hidden bg-[#d2dee7] text-slate-950";

  const markNotificationsAsRead = () => {
    setIsNotificationsOpen((current) => !current);
    if (notifications.length === 0) return;

    const notificationKey = `ops_matrix_read_notifications_admin_${employeeId || "admin"}`;
    const nextReadIds = notifications.map((notification) => notification.id);
    localStorage.setItem(notificationKey, JSON.stringify(nextReadIds));
    setUnreadNotificationIds(new Set());
  };

  const startOutboundCall = (target: { ext: string; name: string }) => {
    window.dispatchEvent(
      new CustomEvent("ops:sip-outbound-call", {
        detail: target,
      }),
    );
    setIsOutboundDirectoryOpen(false);
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut();
    } catch (error) {
      console.error("[DashboardShell] Logout failed", error);
    } finally {
      window.dispatchEvent(new Event("ops:sip-logout"));
      localStorage.removeItem("ops_matrix_auth");
      localStorage.removeItem("user_role");
      localStorage.removeItem("employee_id");
      localStorage.removeItem("ops_matrix_username");
      localStorage.removeItem("ops_matrix_sip_extension");
      localStorage.removeItem("it_webrtc_inbound_extension");
      router.push("/login");
    }
  };

  return (
    <main 
      className={`dashboard-light-theme relative min-h-screen ${workspaceMainClass}`}
      dir={language === "ar" ? "rtl" : "ltr"}
    >
      {isLightWorkspacePage && (
        <>
          <div
            className={`pointer-events-none fixed inset-0 z-0 ${
              isBirdieAgentPage
                ? "bg-[radial-gradient(circle_at_15%_18%,rgba(21,101,192,0.12),transparent_32%),radial-gradient(circle_at_85%_10%,rgba(21,101,192,0.08),transparent_28%),radial-gradient(circle_at_50%_92%,rgba(250,204,21,0.07),transparent_34%)]"
                : "bg-[radial-gradient(circle_at_18%_20%,rgba(45,212,191,0.18),transparent_34%),radial-gradient(circle_at_82%_12%,rgba(251,146,60,0.16),transparent_30%),radial-gradient(circle_at_50%_90%,rgba(56,189,248,0.14),transparent_36%)]"
            }`}
          />
          {isCallCenterEgyPage && (
          <div
            className="pointer-events-none fixed inset-0 z-0 opacity-[0.05]"
            style={{
              backgroundImage: "url('/Logos/Sanad.jpg')",
              backgroundPosition: "center",
              backgroundRepeat: "no-repeat",
              backgroundSize: "cover",
            }}
          />
          )}
        </>
      )}
      <div
        className={`relative z-10 mx-auto flex min-h-screen w-full min-w-0 flex-col overflow-x-hidden pb-safe lg:flex-row ${
          isMegaChatFullBleedPage ? "max-w-full gap-0 p-2 sm:p-2 lg:p-2" : "max-w-[1600px] gap-3 p-2 sm:gap-5 sm:p-3 lg:p-6"
        }`}
      >
        <aside
          className={`hidden w-80 shrink-0 rounded-3xl border border-slate-400/70 bg-[#e7eff5] p-6 text-slate-950 shadow-[0_22px_55px_rgba(15,23,42,0.12)] ${
            isShellSidebarHidden ? "" : "lg:block"
          }`}
        >
          <Link
            href="/"
            className={`group mb-8 flex items-center gap-3 rounded-2xl border p-3 transition-all duration-300 ${
              isLightWorkspacePage
                ? isBirdieAgentPage
                  ? "border-slate-200/80 bg-white shadow-sm hover:border-blue-300 hover:bg-blue-50/60"
                  : "border-slate-200/80 bg-white shadow-sm hover:border-teal-300 hover:bg-teal-50/60"
                : "border-white/10 bg-slate-900/35 hover:border-cyan-300/50 hover:bg-cyan-500/10 hover:shadow-[0_0_24px_rgba(34,211,238,0.18)]"
            }`}
          >
            <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl p-2 transition-transform duration-300 group-hover:scale-105 ${
              isLightWorkspacePage
                ? isBirdieAgentPage
                  ? "border border-blue-200/70 bg-gradient-to-br from-blue-50 to-white shadow-sm"
                  : "border border-teal-200/70 bg-gradient-to-br from-teal-50 to-orange-50 shadow-sm"
                : "border border-cyan-300/30 bg-slate-950/60 shadow-[0_0_22px_rgba(34,211,238,0.16)]"
            }`}>
              <Image
                src="/mega-trust-logo.png"
                alt="MegaTrust Group logo"
                width={36}
                height={36}
                className="h-9 w-9 object-contain"
                priority
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-xl font-black tracking-tight text-slate-950">
                MegaMatrix
              </p>
              <p className={`mt-0.5 font-mono text-[10px] uppercase tracking-[0.22em] ${
                isBirdieAgentPage ? "text-blue-600/90" : "text-teal-600/90"
              }`}>
                Ops Center
              </p>
            </div>
          </Link>

          <div
            dir={language === "ar" ? "rtl" : "ltr"}
            className={`mb-5 inline-flex w-full items-center justify-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold ${
            isBirdieAgentPage
              ? "border-blue-200 bg-blue-50 text-blue-800"
              : isLightWorkspacePage
                ? "border-teal-200 bg-teal-50 text-teal-800"
                : "border-teal-200 bg-teal-50 text-teal-800"
          }`}>
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {isCallCenterEgyPage
              ? language === "ar"
                ? "منصة مركز اتصال سند"
                : "Sanad Call Center Platform"
              : isBirdieAgentPage
                ? language === "ar"
                  ? "بيردي — داش كام برو السعودية"
                  : "Birdie Dash Cam Pro — KSA"
              : t.platformModules}
          </div>

          <nav className={`space-y-3 ${language === "ar" ? "text-right" : "text-left"}`}>
            {isM2031ItUser
              ? m2031NavLinks.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center gap-2 rounded-2xl border px-3 py-3 text-sm transition hover:-translate-y-0.5 hover:shadow-[0_18px_42px_rgba(15,23,42,0.12)] ${
                        isActive
                          ? "border-sky-400 bg-sky-200/90 text-slate-950 shadow-sm"
                          : "border-sky-200 bg-white text-slate-800 hover:border-sky-300 hover:bg-sky-50"
                      }`}
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-100 text-sky-800">
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-base font-black leading-tight text-slate-950">
                          {getNavItemTitle(item)}
                        </span>
                        <span className="mt-1 block text-xs font-semibold leading-snug text-slate-700">
                          {getNavItemDescription(item)}
                        </span>
                      </span>
                    </Link>
                  );
                })
              : visibleNavGroups.map((group) => {
                  const GroupIcon = group.icon;
                  const groupHref =
                    isCallCenterCrmManagerUser && group.id === "call-center"
                      ? "/dashboard/call-center/manager"
                      : isAdminUser || isCallCenterCrmManagerUser
                      ? group.sectionHref
                      : group.items[0]?.href || group.sectionHref;
                  const activeGroup =
                    pathname === group.sectionHref ||
                    pathname.startsWith(`${group.sectionHref}/`) ||
                    group.items.some(
                      (item) =>
                        pathname === item.href || pathname.startsWith(`${item.href}/`),
                    );

                  return (
                    <Link
                      key={group.id}
                      href={groupHref}
                      className={`group/nav flex items-center gap-3 rounded-2xl border p-2.5 transition ${
                        activeGroup
                          ? "border-[#c7d3e3] bg-[#ffffff] shadow-[0_8px_24px_-14px_rgba(15,23,42,0.4)]"
                          : "border-transparent hover:border-[#d8e0ec] hover:bg-[#ffffff]"
                      }`}
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${group.headerIconClass}`}
                      >
                        <GroupIcon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-bold text-[#0f172a]">
                          {group.title[language]}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] font-semibold leading-snug text-[#64748b]">
                          {group.subtitle[language]}
                        </p>
                      </div>
                      <ChevronRight
                        className={`h-4 w-4 shrink-0 text-[#94a3b8] transition ${
                          language === "ar" ? "rotate-180" : ""
                        } ${activeGroup ? "opacity-100" : "opacity-0 group-hover/nav:opacity-60"}`}
                      />
                    </Link>
                  );
                })}
          </nav>

          <nav className={`hidden space-y-2 ${language === "ar" ? "text-right" : "text-left"}`}>
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`group flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition-all duration-300 ${
                    isActive
                      ? isBirdieAgentPage
                        ? "border-blue-300 bg-blue-50 text-blue-950 shadow-sm"
                        : isLightWorkspacePage
                          ? "border-teal-300 bg-teal-50 text-teal-950 shadow-sm"
                          : item.activeClass
                      : isBirdieAgentPage
                        ? "border-slate-200 bg-white text-slate-800 hover:border-blue-200 hover:bg-blue-50/70"
                        : isLightWorkspacePage
                          ? "border-slate-200 bg-white text-slate-800 hover:border-teal-200 hover:bg-teal-50/70"
                          : `border-white/10 bg-slate-900/35 text-slate-200 ${item.hoverClass}`
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-transform duration-300 group-hover:scale-110 ${
                      isBirdieAgentPage
                        ? isActive
                          ? "text-blue-700"
                          : "text-blue-600"
                        : isLightWorkspacePage
                          ? isActive
                            ? "text-teal-700"
                            : "text-teal-600"
                          : item.iconClass
                    }`}
                  />
                  <span className="min-w-0">
                    <span className={`block leading-tight ${isLightWorkspacePage ? "text-sm font-bold" : "font-medium"}`}>
                      {item.href === "/dashboard/subscriptions"
                        ? language === "ar"
                          ? "الاشتراكات والفواتير"
                          : "Company Subscriptions"
                        : item.href === "/dashboard/monitoring"
                          ? language === "ar"
                            ? "المراقبة والأنظمة الحية"
                            : "Live Monitoring"
                        : item.href === "/dashboard/taskedin-migration"
                          ? language === "ar"
                            ? "ترحيل بيانات Taskedin"
                            : "Taskedin Migration"
                        : item.href === "/dashboard/crm/manage"
                          ? language === "ar"
                            ? "إدارة CRM"
                            : "CRM Management"
                        : item.href === "/dashboard/crm/call-center-sim"
                          ? language === "ar"
                            ? "محاكاة الكول سنتر"
                            : "Call Center Simulator"
                        : item.href === "/dashboard/invoices"
                          ? language === "ar"
                            ? "الفواتير"
                            : "Invoices"
                        : item.href === "/dashboard/invoices/service-invoices/hetzner"
                          ? language === "ar"
                            ? "فاتورة Hetzner"
                            : "Hetzner Invoice"
                        : item.href === "/dashboard/it-access-coordination"
                          ? language === "ar"
                            ? "تنسيق صلاحيات IT"
                            : "IT Access coordination"
                        : item.href === "/dashboard/agent"
                          ? language === "ar"
                            ? "الكول سنتر"
                            : "Call Center Workplace"
                        : item.href === "/dashboard/call-center-egy"
                          ? language === "ar"
                            ? "مركز اتصال سند"
                            : "Sanad Call Center"
                          : t[item.labelKey as keyof typeof t]}
                    </span>
                    <span className={`mt-1 block text-xs leading-snug ${
                      isLightWorkspacePage ? "font-medium text-slate-600" : "text-[11px] text-slate-400"
                    }`}>
                      {item.href === "/dashboard/taskedin-migration"
                        ? language === "ar"
                          ? "نقل وتدقيق بيانات التشغيل القديمة"
                          : "Migrate and validate legacy operations data"
                        : item.href === "/dashboard/it-access-coordination"
                          ? language === "ar"
                            ? "إدارة ومشاركة كلمات المرور والصلاحيات لفريق IT"
                            : "Secure vault sharing for IT credentials"
                        : item.href === "/dashboard/monitoring"
                          ? language === "ar"
                            ? "مراقبة البنية التحتية ونبض الخدمات"
                            : "Infrastructure and live services pulse"
                        : item.href === "/dashboard/crm/manage"
                          ? language === "ar"
                            ? "واجهة Odoo CRM الكاملة"
                            : "The full Odoo CRM interface"
                        : item.href === "/dashboard/crm/call-center-sim"
                          ? language === "ar"
                            ? "اختبار سيناريوهات الاتصال والعملاء"
                            : "Test calling and lead handling flows"
                        : item.href === "/dashboard/invoices"
                          ? language === "ar"
                            ? "متابعة فواتير وخدمات الشركة"
                            : "Company billing and service invoices"
                        : item.href === "/dashboard/invoices/service-invoices/hetzner"
                          ? language === "ar"
                            ? "عرض وإدارة فاتورة Hetzner"
                            : "View and manage the Hetzner invoice"
                          : item.href === "/dashboard/agent"
                            ? language === "ar"
                              ? "مساحة عمل الوكلاء والاتصال بالعملاء"
                              : "Agent leads, notes, and click-to-call"
                            : item.href === "/dashboard/call-center-egy"
                              ? language === "ar"
                                ? "مؤسسة تطبيق سند — تسجيل ومتابعة المكالمات"
                                : "Sanad Application Foundation — call registration workspace"
                              : t[item.descriptionKey as keyof typeof t]}
                    </span>
                  </span>
                </Link>
              );
            })}
          </nav>
        </aside>

        {/* Collapse / expand the sidebar — an arrow sitting at the sidebar's edge. */}
        <div className="hidden shrink-0 items-center lg:flex">
          <button
            type="button"
            onClick={onToggleShellSidebar}
            aria-label={isShellSidebarHidden ? "إظهار القائمة الجانبية" : "إخفاء القائمة الجانبية"}
            title={isShellSidebarHidden ? "إظهار القائمة الجانبية" : "إخفاء القائمة الجانبية"}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 shadow-md transition hover:bg-slate-100 hover:text-slate-900"
          >
            {isShellSidebarHidden ? (
              <ChevronRight className="h-5 w-5" />
            ) : (
              <ChevronLeft className="h-5 w-5" />
            )}
          </button>
        </div>

        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="min-w-0 w-full max-w-full flex-1 overflow-x-hidden"
        >
          <div className={`${isLightHeader ? "border border-slate-200/80 bg-white/90 text-slate-800 shadow-[0_16px_40px_rgba(15,23,42,0.08)]" : "glass-panel"} relative z-[120] mb-3 grid max-w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-xl px-2.5 py-2 sm:mb-5 sm:flex sm:flex-wrap sm:gap-3 sm:rounded-2xl sm:px-3 sm:py-3 lg:rounded-3xl lg:px-5`}>
            <div className="flex min-w-0 items-center gap-2 sm:flex-1 sm:gap-3">
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg p-1 sm:h-10 sm:w-10 sm:rounded-xl sm:p-1.5 lg:h-11 lg:w-11 lg:rounded-2xl lg:p-2 ${isMegaChatFullBleedPage ? "border border-amber-200/70 bg-amber-50" : isBirdieAgentPage ? "border border-blue-200/70 bg-gradient-to-br from-blue-50 to-white shadow-sm" : isLightWorkspacePage ? "border border-teal-200/70 bg-gradient-to-br from-teal-50 to-orange-50 shadow-sm" : "border border-cyan-300/25 bg-slate-950/60 shadow-[0_0_18px_rgba(34,211,238,0.14)]"}`}>
                {isMegaChatFullBleedPage ? (
                  <MessagesSquare className="h-5 w-5 text-amber-700 sm:h-6 sm:w-6" />
                ) : (
                  <Image
                    src="/mega-trust-logo.png"
                    alt="MegaTrust Group logo"
                    width={36}
                    height={36}
                    className="h-9 w-9 object-contain"
                    priority
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className={`truncate text-sm font-black tracking-tight sm:text-base lg:text-lg ${isMegaChatFullBleedPage ? "text-amber-800" : isBirdieAgentPage ? "text-blue-800" : isCallCenterEgyPage ? "text-teal-800" : "text-slate-950"}`}>
                  {isMegaChatFullBleedPage
                    ? "MegaChat"
                    : isCallCenterEgyPage
                      ? (language === "ar" ? "سند — مركز الاتصال" : "Sanad Call Center")
                      : isBirdieAgentPage
                        ? (language === "ar" ? "بيردي — مركز الاتصال" : "Birdie Call Center")
                        : "MegaMatrix"}
                </p>
                <p className={`truncate text-[10px] font-semibold text-slate-500 sm:hidden ${isLightHeader ? "" : "hidden"}`}>
                  {displayName}
                </p>
                <p className={`hidden font-mono text-[10px] uppercase tracking-[0.2em] sm:block ${isMegaChatFullBleedPage ? "text-amber-600/80" : isBirdieAgentPage ? "text-blue-600/80" : isLightWorkspacePage ? "text-teal-600/80" : "text-cyan-300/80"}`}>
                  {isMegaChatFullBleedPage
                    ? (pathname.startsWith("/dashboard/birdie-support")
                      ? "SUPPORT"
                      : isHudaMegaChatPage
                        ? "CALL CENTER"
                        : isToqaMegaChatPage
                          ? "CAMPAIGN MONITOR"
                          : "BIRDIE SALES")
                    : isBirdieAgentPage
                      ? "birdie KSA"
                      : "Ops Center"}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1 sm:ms-auto sm:gap-2 lg:gap-3">
              {/* The name card is the way into the employee's own account: their
                  picture and their password. It used to take an IT ticket. */}
              <Link
                href="/dashboard/account"
                title={language === "en" ? "My account" : "حسابى"}
                className={`hidden min-w-0 items-center gap-2 rounded-2xl px-3 py-2 transition hover:-translate-y-0.5 md:flex ${isLightHeader ? "border border-slate-200/80 bg-slate-50/90 shadow-sm hover:border-teal-300" : "border border-cyan-300/20 bg-slate-950/45 shadow-[0_0_18px_rgba(34,211,238,0.1)] backdrop-blur-md hover:border-cyan-300/50"}`}
              >
                {/* The icon renders mis-themed (dark-glass styling) on the MegaChat
                    full-bleed pages, which are always light — invisible against
                    their white header. Name + title alone read fine without it. */}
                {isMegaChatFullBleedPage ? null : avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-cyan-300/40"
                  />
                ) : (
                  <UserCircle2 className={`h-5 w-5 shrink-0 ${isBirdieAgentPage ? "text-blue-600" : isLightWorkspacePage ? "text-teal-600" : "text-cyan-300"}`} />
                )}
                <div className="min-w-0">
                  <p className={`max-w-48 truncate text-sm font-bold ${isLightHeader ? "text-slate-800" : "text-slate-100"}`}>
                    {displayName}
                  </p>
                  <p className={`max-w-48 truncate text-[10px] uppercase tracking-[0.14em] ${isLightHeader ? "text-slate-500" : "text-slate-400"}`}>
                    {displayTitle}
                  </p>
                </div>
              </Link>

              {/* Hidden outright on the technical-support pages by request — support
                  agents do not use the internal directory from here. */}
              {!isBirdieAgentPage && !pathname.startsWith("/dashboard/birdie-support") && sessionUsername !== "asmaa.ahmed" && (
              <button
                type="button"
                onClick={() => setIsOutboundDirectoryOpen(true)}
                title={language === "en" ? "Internal Call Directory" : "دليل الاتصال الداخلي"}
                className={`group inline-flex mobile-touch items-center justify-center gap-2 rounded-xl px-3 transition-all duration-200 active:scale-[0.98] sm:hover:-translate-y-0.5 ${
                  isLightHeader
                    ? "border border-teal-200/80 bg-teal-50 text-teal-800 shadow-sm hover:border-teal-300 hover:bg-teal-100"
                    : "border border-emerald-300/45 bg-emerald-500/15 text-emerald-100 shadow-[0_0_22px_rgba(16,185,129,0.22)] backdrop-blur-md hover:border-emerald-300/75 hover:bg-emerald-500/25"
                }`}
                aria-label={language === "en" ? "Internal Call Directory" : "دليل الاتصال الداخلي"}
              >
                <PhoneCall className="h-4 w-4 transition-transform duration-200 group-hover:scale-110" />
                <span className="hidden text-xs font-black lg:inline">
                  {language === "en" ? "Internal Calls" : "الاتصال الداخلي"}
                </span>
              </button>
              )}

              {/* Connected/offline read of the new support line's own WhatsApp
                  session — support agents asked to see this at a glance. */}
              {pathname.startsWith("/dashboard/birdie-support") && (
                <span
                  title={language === "en" ? "New support line's WhatsApp connection" : "حالة اتصال خط الدعم الفني الجديد بالواتساب"}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-black ${
                    supportLineConnected === true
                      ? "border-emerald-300/70 bg-emerald-50 text-emerald-700"
                      : supportLineConnected === false
                        ? "border-rose-300/70 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-slate-50 text-slate-400"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      supportLineConnected === true
                        ? "bg-emerald-500"
                        : supportLineConnected === false
                          ? "animate-pulse bg-rose-500"
                          : "bg-slate-300"
                    }`}
                  />
                  <span className="hidden text-xs font-black lg:inline">
                    {supportLineConnected === true
                      ? (language === "en" ? "Support line online" : "خط الدعم متصل")
                      : supportLineConnected === false
                        ? (language === "en" ? "Support line offline" : "خط الدعم غير متصل")
                        : (language === "en" ? "Checking…" : "جارِ التحقق…")}
                  </span>
                </span>
              )}

              {isAdminUser && (
              <div ref={notificationsRef} className="relative">
                <button
                  type="button"
                  onClick={markNotificationsAsRead}
                  title={language === "en" ? "Notifications" : "الإشعارات"}
                  className={`group relative inline-flex mobile-touch h-11 w-11 items-center justify-center rounded-xl transition-all duration-200 active:scale-[0.98] sm:hover:-translate-y-0.5 ${
                    isBirdieAgentPage
                      ? "border border-slate-200/80 bg-white text-slate-600 shadow-sm hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                      : isLightWorkspacePage
                        ? "border border-slate-200/80 bg-white text-slate-600 shadow-sm hover:border-teal-300 hover:bg-teal-50 hover:text-teal-700"
                        : "border border-slate-800/85 bg-slate-900/50 text-slate-300 shadow-[0_0_15px_rgba(15,23,42,0.25)] backdrop-blur-md hover:border-cyan-400/40 hover:bg-cyan-500/10 hover:text-cyan-100"
                  }`}
                  aria-label={language === "en" ? "Notifications" : "الإشعارات"}
                >
                  <Bell className="h-4 w-4 transition-colors duration-200 group-hover:text-cyan-300" />
                  {unreadNotificationIds.size > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full border border-rose-200/50 bg-rose-500 px-1 text-[10px] font-black text-white shadow-[0_0_16px_rgba(244,63,94,0.65)]">
                      {unreadNotificationIds.size > 9 ? "9+" : unreadNotificationIds.size}
                    </span>
                  )}
                </button>

                {isNotificationsOpen && (
                  <div
                    className={`absolute top-12 z-[9999] w-96 max-w-[calc(100vw-2rem)] rounded-3xl border border-cyan-300/40 bg-slate-950/98 p-4 shadow-[0_0_55px_rgba(34,211,238,0.32)] backdrop-blur-2xl ring-1 ring-cyan-400/10 ${
                      language === "ar" ? "left-0 text-right" : "right-0 text-left"
                    }`}
                  >
                    <div className="mb-3 flex items-center justify-between gap-3 border-b border-white/10 pb-3">
                      <div>
                        <p className="text-sm font-black text-white">
                          {language === "ar" ? "الإشعارات" : "Notifications"}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {language === "ar"
                            ? "نشاط m_2031 وموافقات الصرف"
                            : "m_2031 activity & disbursement approvals"}
                        </p>
                      </div>
                      <span className="rounded-full border border-cyan-300/25 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-100">
                        {notifications.length}
                      </span>
                    </div>

                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {notifications.length === 0 ? (
                        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-400">
                          {language === "ar"
                            ? "لا توجد إشعارات جديدة حتى الآن."
                            : "No notifications yet."}
                        </div>
                      ) : (
                        notifications.map((notification) => (
                          <div
                            key={notification.id}
                            className="rounded-2xl border border-white/10 bg-white/[0.04] p-3 transition hover:border-cyan-300/30 hover:bg-cyan-500/10"
                          >
                            <div className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                              <div className="min-w-0">
                                <p className="text-xs font-bold text-slate-100">
                                  {notification.title}
                                </p>
                                <p className="mt-1 truncate text-[11px] text-slate-400">
                                  {notification.body}
                                </p>
                                <p className="mt-2 font-mono text-[10px] text-cyan-300/70">
                                  {new Date(notification.created_at).toLocaleString(
                                    language === "ar" ? "ar-EG" : "en-US",
                                  )}
                                </p>
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* The same account page, for phones: the name card beside it is
                  md-and-up only, and most of the team works from a phone. */}
              <Link
                href="/dashboard/account"
                title={language === "en" ? "My account" : "حسابى"}
                aria-label={language === "en" ? "My account" : "حسابى"}
                className={`group inline-flex mobile-touch items-center justify-center rounded-xl px-2.5 transition-all duration-200 active:scale-[0.98] sm:hover:-translate-y-0.5 md:hidden ${
                  isLightHeader
                    ? "border border-slate-200/80 bg-white text-slate-600 shadow-sm hover:border-teal-200 hover:bg-teal-50"
                    : "border border-slate-800/85 bg-slate-900/50 text-slate-300 shadow-[0_0_15px_rgba(15,23,42,0.25)] backdrop-blur-md hover:border-cyan-400/30"
                }`}
              >
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarUrl}
                    alt={displayName}
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <UserCircle2 className="h-5 w-5" />
                )}
              </Link>

              <LanguageSwitcher variant="light" />
              <button
                type="button"
                onClick={handleLogout}
                title={language === "en" ? "Logout" : "تسجيل الخروج"}
                className={`group inline-flex mobile-touch items-center gap-2 rounded-xl px-3 text-sm font-medium transition-all duration-200 active:scale-[0.98] sm:hover:-translate-y-0.5 ${
                  isLightHeader
                    ? "border border-slate-200/80 bg-white text-slate-600 shadow-sm hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                    : "border border-slate-800/85 bg-slate-900/50 text-slate-300 shadow-[0_0_15px_rgba(15,23,42,0.25)] backdrop-blur-md hover:border-rose-500/30 hover:bg-rose-950/20 hover:text-rose-100"
                }`}
                aria-label={language === "en" ? "Logout" : "تسجيل الخروج"}
              >
                <LogOut className="h-4 w-4 text-slate-400 transition-colors duration-200 group-hover:text-rose-400" />
                <span className="hidden sm:inline">
                  {language === "en" ? "LogOut" : "خروج"}
                </span>
              </button>
            </div>
          </div>
          <nav
            className={`mb-3 flex gap-2 overflow-x-auto rounded-2xl border border-slate-300/70 bg-[#e7eff5]/95 p-2 shadow-[0_14px_34px_rgba(15,23,42,0.08)] lg:hidden ${
              language === "ar" ? "text-right" : "text-left"
            }`}
            aria-label={language === "ar" ? "أقسام النظام" : "System sections"}
          >
            {isM2031ItUser
              ? m2031NavLinks.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex min-w-[210px] items-center gap-2 rounded-xl border px-3 py-2.5 transition ${
                        isActive
                          ? "border-sky-400 bg-sky-200/90 text-slate-950"
                          : "border-sky-200 bg-white text-slate-800 hover:border-sky-300"
                      }`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-sky-100 text-sky-800">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-black text-slate-950">
                          {getNavItemTitle(item)}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-700">
                          {getNavItemDescription(item)}
                        </span>
                      </span>
                    </Link>
                  );
                })
              : visibleNavGroups.map((group) => {
              const GroupIcon = group.icon;
              const groupHref =
                isCallCenterCrmManagerUser && group.id === "call-center"
                  ? "/dashboard/call-center/manager"
                  : isAdminUser || isCallCenterCrmManagerUser
                  ? group.sectionHref
                  : group.items[0]?.href || group.sectionHref;
              const activeGroup =
                pathname === group.sectionHref ||
                pathname.startsWith(`${group.sectionHref}/`) ||
                group.items.some((item) =>
                  pathname === item.href || pathname.startsWith(`${item.href}/`),
                );

              return (
                <Link
                  key={group.id}
                  href={groupHref}
                  className={`flex min-w-[210px] items-center gap-2 rounded-xl border px-3 py-2.5 transition ${
                    activeGroup
                      ? "border-[#c7d3e3] bg-[#ffffff] shadow-[0_8px_24px_-14px_rgba(15,23,42,0.4)]"
                      : "border-[#e2e8f0] bg-[#ffffff] hover:border-[#cbd5e1]"
                  }`}
                >
                  <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${group.headerIconClass}`}>
                    <GroupIcon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-bold text-[#0f172a]">
                      {group.title[language]}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] font-semibold text-[#64748b]">
                      {group.subtitle[language]}
                    </span>
                  </span>
                </Link>
              );
            })}
          </nav>
          {isOutboundDirectoryOpen && (
            <div
              className={`fixed inset-0 z-[2147483000] flex justify-center overflow-y-auto p-4 backdrop-blur-xl sm:p-6 ${
                isLightWorkspacePage ? "items-start bg-slate-900/35 pt-4 sm:pt-5" : "items-center bg-black/80"
              }`}
              onClick={() => setIsOutboundDirectoryOpen(false)}
            >
              <div
                className={`w-full max-w-5xl overflow-hidden rounded-3xl border ${
                  isLightWorkspacePage
                    ? "max-h-[min(88vh,calc(100vh-2rem))] border-slate-200/90 bg-white/95 shadow-[0_28px_80px_rgba(15,23,42,0.18)]"
                    : "max-h-[88vh] border-emerald-300/30 bg-slate-950/95 shadow-[0_0_90px_rgba(16,185,129,0.34)]"
                }`}
                dir={language === "ar" ? "rtl" : "ltr"}
                onClick={(event) => event.stopPropagation()}
              >
                {(() => {
                  const directoryCopy = internalDirectoryModalCopy[language];
                  const sourceExtension = getSessionSipExtension(sessionUsername);
                  const badgeLabel = isLightWorkspacePage
                    ? directoryCopy.badgeSanad
                    : directoryCopy.badgeDefault;

                  return (
                    <>
                <div
                  className={`flex flex-col gap-4 border-b p-5 sm:flex-row sm:items-center sm:justify-between ${
                    isLightWorkspacePage
                      ? "border-slate-200 bg-gradient-to-r from-teal-50 via-white to-orange-50"
                      : "border-white/10 bg-gradient-to-l from-emerald-500/10 via-cyan-500/5 to-transparent"
                  }`}
                >
                  <div>
                    <p
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] ${
                        isLightWorkspacePage
                          ? "border-teal-200 bg-teal-50 text-teal-800"
                          : "border-emerald-300/30 bg-emerald-500/10 font-mono tracking-[0.24em] text-emerald-200"
                      }`}
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      {badgeLabel}
                    </p>
                    <h2
                      className={`mt-3 text-2xl font-black ${
                        isLightWorkspacePage ? "text-slate-900" : "text-white"
                      }`}
                    >
                      {directoryCopy.title(sourceExtension)}
                    </h2>
                    <p
                      className={`mt-1 text-sm ${
                        isLightWorkspacePage ? "text-slate-600" : "text-slate-400"
                      }`}
                    >
                      {directoryCopy.subtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsOutboundDirectoryOpen(false)}
                    className={`rounded-2xl border px-4 py-2 text-sm font-bold transition ${
                      isLightWorkspacePage
                        ? "border-slate-200 bg-white text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                        : "border-white/10 bg-white/[0.04] text-slate-200 hover:border-rose-300/40 hover:bg-rose-500/10 hover:text-rose-100"
                    }`}
                  >
                    {directoryCopy.close}
                  </button>
                </div>

                <div className="max-h-[68vh] space-y-5 overflow-y-auto p-5">
                  {extensionDirectoryGroups.map((group) => {
                    const groupCopy =
                      internalDirectoryGroupCopy[group.title]?.[language] ?? {
                        title: group.title,
                        subtitle: group.subtitle,
                      };

                    return (
                    <section
                      key={group.title}
                      className={`rounded-3xl border p-4 ${
                        isLightWorkspacePage
                          ? "border-slate-200 bg-slate-50/80"
                          : "border-white/10 bg-white/[0.035]"
                      }`}
                    >
                      <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                          <h3
                            className={`text-base font-black ${
                              isLightWorkspacePage ? "text-slate-900" : "text-white"
                            }`}
                          >
                            {groupCopy.title}
                          </h3>
                          <p
                            className={`text-xs ${
                              isLightWorkspacePage ? "text-slate-600" : "text-slate-400"
                            }`}
                          >
                            {groupCopy.subtitle}
                          </p>
                        </div>
                        <span
                          className={`w-fit rounded-full border px-2.5 py-1 text-[10px] font-bold ${
                            isLightWorkspacePage
                              ? "border-teal-200 bg-teal-50 text-teal-800"
                              : "border-cyan-300/25 bg-cyan-500/10 text-cyan-100"
                          }`}
                        >
                          {directoryCopy.extensions(group.items.length)}
                        </span>
                      </div>

                      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {group.items.map((item) => (
                          <div
                            key={`${group.title}-${item.ext}`}
                            className={`flex items-center justify-between gap-3 rounded-2xl border p-3 transition ${
                              isLightWorkspacePage
                                ? "border-slate-200 bg-white hover:border-teal-200 hover:bg-teal-50/60 hover:shadow-sm"
                                : "border-slate-700/70 bg-slate-950/70 hover:border-emerald-300/40 hover:bg-emerald-500/10"
                            }`}
                          >
                            <div className="min-w-0">
                              <p
                                className={`truncate text-sm font-black ${
                                  isLightWorkspacePage ? "text-slate-900" : "text-slate-100"
                                }`}
                              >
                                {item.name}
                              </p>
                              <p
                                className={`mt-1 font-mono text-xs ${
                                  isLightWorkspacePage ? "text-teal-700" : "text-emerald-300"
                                }`}
                                dir="ltr"
                              >
                                {directoryCopy.extension(item.ext)}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => startOutboundCall(item)}
                              className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-black transition hover:-translate-y-0.5 ${
                                isLightWorkspacePage
                                  ? "border-teal-200 bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-sm hover:brightness-105"
                                  : "border-emerald-300/40 bg-emerald-500/15 text-emerald-100 shadow-[0_0_18px_rgba(16,185,129,0.16)] hover:bg-emerald-500/25"
                              }`}
                            >
                              <PhoneCall className="h-4 w-4" />
                              {directoryCopy.call}
                            </button>
                          </div>
                        ))}
                      </div>
                    </section>
                    );
                  })}
                </div>
                    </>
                  );
                })()}
              </div>
            </div>
          )}
          <BuildWatcher />
          <InboundCallReceiver
            showPanel={false}
            incomingEnabled={!isCallCenterEgyOnlyUser || isLightWorkspacePage}
            suppressCallModal={false}
            inboundModalVariant={isLightWorkspacePage ? "light" : "dark"}
          />
          {children}
        </motion.section>
      </div>
    </main>
  );
}
