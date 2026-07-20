import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
  {
    href: "/dashboard/invoices",
    badge: "INVOICES",
    icon: "file",
    title: { ar: "صفحات الفواتير كاملة", en: "Full Invoice Pages" },
    description: {
      ar: "بوابة الفواتير والخدمات ومتابعة الحسابات والفواتير المرتبطة بها.",
      en: "Invoice and services gateway for accounts, billing records, and related invoices.",
    },
  },
  {
    href: "/dashboard/subscriptions",
    badge: "TOTAL COST",
    icon: "wallet",
    title: { ar: "تكاليف شاملة", en: "Total Costs" },
    description: {
      ar: "عرض شامل للاشتراكات والتكاليف المتكررة ومؤشرات الإنفاق.",
      en: "Full view of subscriptions, recurring costs, and spend indicators.",
    },
  },
  {
    href: "/dashboard/invoices/service-invoices/hetzner",
    badge: "HETZNER",
    icon: "file",
    title: { ar: "فاتورة Hetzner", en: "Hetzner Invoice" },
    description: {
      ar: "إدارة تفصيلية لفاتورة Hetzner والسيرفرات والتكاليف المرتبطة بها.",
      en: "Detailed management for Hetzner invoices, servers, and related costs.",
    },
  },
];

export default function CostsSectionPage() {
  return (
    <DepartmentSectionPage
      badge="Costs & Billing"
      title={{ ar: "التكاليف والفواتير", en: "Costs & Billing Workspace" }}
      subtitle={{
        ar: "مساحة مالية مستقلة للفواتير والتكاليف الشاملة حتى لا تتداخل مع باقي وحدات التشغيل.",
        en: "An independent finance workspace for invoices and total costs to avoid overlap with operational modules.",
      }}
      tone="amber"
      modules={modules}
    />
  );
}
