import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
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

export default function ItSectionPage() {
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
