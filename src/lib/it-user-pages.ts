import {
  Activity,
  Building2,
  FileText,
  Headphones,
  KeyRound,
  Package,
  Users2,
  Wallet,
} from "lucide-react";

export type ItUsername = "m_3002" | "m_2030" | "m_2031";

export const itUserProfiles = {
  m_3002: {
    username: "m_3002",
    title: "IT Finance & Operations",
    arTitle: "IT - التشغيل والفواتير",
    description:
      "Pages available for m_3002 with IT operations plus billing and subscription control.",
    arDescription:
      "الصفحات المتاحة لليوزر m_3002 وتشمل تشغيل IT مع الفواتير والاشتراكات.",
    modules: [
      {
        href: "/dashboard/support",
        title: "IT Support",
        arTitle: "IT SUPPORT",
        description: "Support tickets and technical task routing.",
        arDescription: "تذاكر الدعم الفني وتوزيع المهام التقنية.",
        icon: Headphones,
      },
      {
        href: "/dashboard/assets",
        title: "Inventory & Custody",
        arTitle: "المخازن والعهد",
        description: "Warehouses, assets, custody, and handover records.",
        arDescription: "المخازن والأصول والعهد ومحاضر التسليم.",
        icon: Package,
      },
      {
        href: "/dashboard/subscriptions",
        title: "Subscriptions",
        arTitle: "الاشتراكات",
        description: "Recurring subscriptions and total cost tracking.",
        arDescription: "الاشتراكات المتكررة ومتابعة إجمالي التكاليف.",
        icon: Wallet,
      },
      {
        href: "/dashboard/invoices",
        title: "Invoices",
        arTitle: "الفواتير",
        description: "Company invoice pages and billing records.",
        arDescription: "صفحات الفواتير وسجلات الحسابات.",
        icon: FileText,
      },
      {
        href: "/dashboard/departments",
        title: "Departments",
        arTitle: "الأقسام",
        description: "Organization structure and department data.",
        arDescription: "الهيكل الإداري وبيانات الأقسام.",
        icon: Building2,
      },
      {
        href: "/dashboard/employees",
        title: "Employees",
        arTitle: "الموظفون",
        description: "Employee records and account data.",
        arDescription: "بيانات الموظفين والحسابات.",
        icon: Users2,
      },
    ],
  },
  m_2030: {
    username: "m_2030",
    title: "IT Technical Operations",
    arTitle: "IT - التشغيل التقني",
    description:
      "Pages available for m_2030 with core IT technical operations and monitoring.",
    arDescription:
      "الصفحات المتاحة لليوزر m_2030 وتشمل التشغيل التقني الأساسي والمراقبة.",
    modules: [
      {
        href: "/dashboard/support",
        title: "IT Support",
        arTitle: "IT SUPPORT",
        description: "Support tickets and technical task routing.",
        arDescription: "تذاكر الدعم الفني وتوزيع المهام التقنية.",
        icon: Headphones,
      },
      {
        href: "/dashboard/assets",
        title: "Inventory & Custody",
        arTitle: "المخازن والعهد",
        description: "Warehouses, assets, custody, and handover records.",
        arDescription: "المخازن والأصول والعهد ومحاضر التسليم.",
        icon: Package,
      },
      {
        href: "/dashboard/it-access-coordination",
        title: "IT Access Coordination",
        arTitle: "تنسيق صلاحيات IT",
        description: "Credential and permission coordination.",
        arDescription: "تنسيق كلمات المرور والصلاحيات.",
        icon: KeyRound,
      },
      {
        href: "/dashboard/monitoring",
        title: "Live Monitoring",
        arTitle: "المراقبة الحية",
        description: "Infrastructure and service health monitoring.",
        arDescription: "مراقبة البنية التحتية وحالة الخدمات.",
        icon: Activity,
      },
      {
        href: "/dashboard/departments",
        title: "Departments",
        arTitle: "الأقسام",
        description: "Organization structure and department data.",
        arDescription: "الهيكل الإداري وبيانات الأقسام.",
        icon: Building2,
      },
      {
        href: "/dashboard/employees",
        title: "Employees",
        arTitle: "الموظفون",
        description: "Employee records and account data.",
        arDescription: "بيانات الموظفين والحسابات.",
        icon: Users2,
      },
    ],
  },
  m_2031: {
    username: "m_2031",
    title: "IT Staff Operations",
    arTitle: "IT - تشغيل الموظفين",
    description:
      "Pages available for m_2031: IT Support (ext 102), Inventory & Custody, and Employees.",
    arDescription:
      "الصفحات المتاحة لليوزر m_2031: الدعم الفني (تحويلة 102)، المخازن والعهد، والموظفون.",
    modules: [
      {
        href: "/dashboard/support",
        title: "IT Support",
        arTitle: "IT SUPPORT",
        description: "IT support desk with SIP extension 102.",
        arDescription: "مكتب الدعم الفني بتحويلة SIP 102.",
        icon: Headphones,
      },
      {
        href: "/dashboard/assets",
        title: "Inventory & Custody",
        arTitle: "المخازن والعهد",
        description: "Warehouses, assets, custody, and handover records.",
        arDescription: "المخازن والأصول والعهد ومحاضر التسليم.",
        icon: Package,
      },
      {
        href: "/dashboard/employees",
        title: "Employees",
        arTitle: "الموظفون",
        description: "Employee records and account data.",
        arDescription: "بيانات الموظفين والحسابات.",
        icon: Users2,
      },
    ],
  },
} as const;
