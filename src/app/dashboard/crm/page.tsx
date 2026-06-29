import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
  {
    href: "/dashboard/crm/manage",
    badge: "CRM CONTROL",
    icon: "crm",
    title: { ar: "تحكم كامل في CRM", en: "Full CRM Control" },
    description: {
      ar: "إدارة الحسابات وجهات الاتصال والعملاء المحتملين وسجلات SuiteCRM من مساحة واحدة.",
      en: "Manage accounts, contacts, leads, and SuiteCRM records from one controlled workspace.",
    },
  },
  {
    href: "/dashboard/crm/call-center-egy-users",
    badge: "SANAD USERS",
    icon: "users",
    title: { ar: "يوزرات كول سنتر مصر سند", en: "Sanad Egypt Users" },
    description: {
      ar: "تحكم في يوزرات كول سنتر مصر سند مع عرض البيانات والامتدادات وحالة كل مستخدم.",
      en: "Control Sanad Egypt call-center users with visible data, extensions, and status.",
    },
  },
  {
    href: "/dashboard/crm/call-center-ksa-users",
    badge: "BIRDIE USERS",
    icon: "users",
    title: { ar: "يوزرات كول سنتر السعودية بيردي", en: "Birdie KSA Users" },
    description: {
      ar: "تحكم في يوزرات كول سنتر السعودية بيردي مع عرض البيانات والامتدادات وحالة كل مستخدم.",
      en: "Control Birdie KSA call-center users with visible data, extensions, and status.",
    },
  },
  {
    href: "/dashboard/crm/call-center-sim",
    badge: "SIM CONTROL",
    icon: "phone",
    title: { ar: "تحكم خطوط الكول سنتر", en: "Call Center SIM Control" },
    description: {
      ar: "متابعة خطوط الكول سنتر وسيناريوهات الاتصال وطبقة الربط التشغيلية.",
      en: "Track call-center lines, calling scenarios, and the operational integration layer.",
    },
  },
];

export default function CrmSectionPage() {
  return (
    <DepartmentSectionPage
      badge="CRM"
      title={{ ar: "CRM", en: "CRM Workspace" }}
      subtitle={{
        ar: "مساحة مستقلة للتحكم في CRM ويوزرات الكول سنتر بدون خلطها مع صفحات التشغيل الأخرى.",
        en: "An independent CRM workspace for CRM control and call-center users without mixing it with other operations pages.",
      }}
      tone="violet"
      modules={modules}
    />
  );
}
