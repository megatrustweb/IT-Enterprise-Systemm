"use client";

import { useEffect, useMemo, useState } from "react";
import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";
import { itUserProfiles, type ItUsername } from "@/lib/it-user-pages";

const allModules: DepartmentModule[] = [
  {
    href: "/dashboard/it/users",
    badge: "USER BASED",
    icon: "shield",
    title: { ar: "صفحات IT حسب اليوزر", en: "IT Pages By Username" },
    description: {
      ar: "بوابة تشغيل IT الرئيسية والصفحات المسموح بها حسب اسم المستخدم والصلاحيات.",
      en: "Main IT operating gateway with access based on the signed-in username and permissions.",
    },
  },
  {
    href: "/dashboard/support",
    badge: "SUPPORT",
    icon: "headphones",
    title: { ar: "IT SUPPORT", en: "IT Support" },
    description: {
      ar: "إدارة طلبات الدعم الفني، التذاكر، توزيع المهام، ومتابعة التنفيذ.",
      en: "Manage support requests, tickets, task routing, and execution follow-up.",
    },
  },
  {
    href: "/dashboard/assets",
    badge: "INVENTORY",
    icon: "assets",
    title: { ar: "المخازن والعهد", en: "Inventory & Custody" },
    description: {
      ar: "إدارة المخازن، الأصول، العهد المسلمة، ومحاضر التسليم والاستلام.",
      en: "Manage warehouses, assets, assigned custody, and handover records.",
    },
  },
  {
    href: "/dashboard/employees",
    badge: "EMPLOYEES",
    icon: "users",
    title: { ar: "الموظفون", en: "Employees" },
    description: {
      ar: "إدارة بيانات الموظفين والحسابات والملفات.",
      en: "Manage employee records, accounts, and profiles.",
    },
  },
  {
    href: "/dashboard/it-access-coordination",
    badge: "ACCESS",
    icon: "key",
    title: { ar: "تنسيق صلاحيات IT", en: "IT Access Coordination" },
    description: {
      ar: "تنظيم ومشاركة صلاحيات وكلمات مرور خدمات IT بشكل محكوم.",
      en: "Coordinate controlled sharing of IT credentials and permissions.",
    },
  },
  {
    href: "/dashboard/monitoring",
    badge: "MONITORING",
    icon: "monitoring",
    title: { ar: "المراقبة الحية", en: "Live Monitoring" },
    description: {
      ar: "متابعة حالة الخدمات والبنية التحتية ونبض الأنظمة.",
      en: "Track services, infrastructure health, and system pulse.",
    },
  },
  {
    href: "/dashboard/calls/gateway",
    badge: "TELEPHONY",
    icon: "phone",
    title: { ar: "سجل الخطوط الأرضية", en: "Landline Call Log" },
    description: {
      ar: "كل مكالمة صادرة وواردة على الجيتواى، بالخط الفعلى — بحث وتصدير.",
      en: "Every inbound and outbound call on the gateway, with the physical line — search and export.",
    },
  },
  {
    href: "/dashboard/taskedin-migration",
    badge: "MIGRATION",
    icon: "database",
    title: { ar: "ترحيل Taskedin", en: "Taskedin Migration" },
    description: {
      ar: "تدقيق وترحيل بيانات التشغيل القديمة مع متابعة جودة النقل.",
      en: "Validate and migrate legacy operations data with quality tracking.",
    },
  },
];

const restrictedItUsers = Object.keys(itUserProfiles) as ItUsername[];

// Admin-only card — central user & permissions management.
const adminUsersModule: DepartmentModule = {
  href: "/dashboard/admin/users",
  badge: "ADMIN",
  icon: "key",
  title: { ar: "إدارة المستخدمين", en: "User Management" },
  description: {
    ar: "لوحة الأدمن للتحكم في كل المستخدمين: الصلاحيات، إنشاء يوزر، والإيقاف المؤقت.",
    en: "Admin console to manage all users: permissions, create users, and suspension.",
  },
};

// Admin-only card — connect a WhatsApp number to Meta (Coexistence onboarding).
const waOnboardingModule: DepartmentModule = {
  href: "/dashboard/admin/whatsapp-onboarding",
  badge: "ADMIN",
  icon: "shield",
  title: { ar: "ربط رقم واتساب بميتا", en: "WhatsApp Onboarding" },
  description: {
    ar: "ربط رقم شغّال على تطبيق واتساب بيزنس بالـCloud API مع بقائه على الموبايل ومزامنة المحادثات.",
    en: "Connect a number that stays on the WhatsApp Business app to the Cloud API and sync its chats.",
  },
};

// Admin-only card — Snapchat Lead Form ads → distributed MegaChat leads.
const snapchatLeadsModule: DepartmentModule = {
  href: "/dashboard/admin/snapchat",
  badge: "ADMIN",
  icon: "shield",
  title: { ar: "ليدز سناب شات", en: "Snapchat Leads" },
  description: {
    ar: "ربط فورم إعلانات سناب شات وتوزيع الليدز أوتوماتيك على الموظفين زي الفيسبوك والانستجرام.",
    en: "Connect Snapchat Lead Form ads and auto-distribute their leads like Facebook and Instagram.",
  },
};

// Admin-only card — connect a Facebook Page (and its Instagram) to MegaChat.
const messengerPagesModule: DepartmentModule = {
  href: "/dashboard/admin/messenger",
  badge: "ADMIN",
  icon: "shield",
  title: { ar: "ربط صفحة فيسبوك وانستجرام", en: "Facebook & Instagram Pages" },
  description: {
    ar: "ربط صفحة الفيسبوك وحساب الانستجرام على نفس تطبيق ميتا بتاع الواتس، وتحديد البراند لكل صفحة.",
    en: "Connect the Facebook Page and its Instagram account on the same Meta app as WhatsApp, and map each page to a brand.",
  },
};

export default function ItSectionPage() {
  const [username, setUsername] = useState("");
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    setUsername(window.localStorage.getItem("ops_matrix_username")?.toLowerCase().trim() || "");
    setIsAdmin(window.localStorage.getItem("user_role") === "admin");
  }, []);

  const modules = useMemo(() => {
    const base =
      !username || !restrictedItUsers.includes(username as ItUsername)
        ? allModules
        : allModules.filter((module) =>
            new Set(itUserProfiles[username as ItUsername].modules.map((m) => m.href)).has(module.href),
          );
    // Only the system owner (admin) sees the User Management card.
    return isAdmin
      ? [adminUsersModule, waOnboardingModule, snapchatLeadsModule, messengerPagesModule, ...base]
      : base;
  }, [username, isAdmin]);

  return (
    <DepartmentSectionPage
      badge="Information Technology"
      title={{ ar: "قسم تكنولوجيا المعلومات", en: "Information Technology Workspace" }}
      subtitle={{
        ar: "مساحة مستقلة لقسم IT تضم الدعم، المخازن والعهد، الصلاحيات، والمراقبة بدون خلطها مع باقي الأقسام.",
        en: "An independent IT workspace for support, inventory, custody, access control, and monitoring without mixing it with other departments.",
      }}
      tone="sky"
      modules={modules}
    />
  );
}
