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

export default function ItSectionPage() {
  const [username, setUsername] = useState("");

  useEffect(() => {
    setUsername(window.localStorage.getItem("ops_matrix_username")?.toLowerCase().trim() || "");
  }, []);

  const modules = useMemo(() => {
    if (!username || !restrictedItUsers.includes(username as ItUsername)) {
      return allModules;
    }

    const allowedHrefs = new Set(
      itUserProfiles[username as ItUsername].modules.map((module) => module.href),
    );

    return allModules.filter((module) => allowedHrefs.has(module.href));
  }, [username]);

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
