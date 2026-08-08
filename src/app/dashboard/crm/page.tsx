import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
  {
    href: "/dashboard/crm/manage",
    badge: "CRM CONTROL",
    icon: "crm",
    title: { ar: "نظام Odoo CRM", en: "Odoo CRM" },
    description: {
      ar: "إدارة العملاء المحتملين والفرص والعروض والمنتجات من واجهة Odoo الكاملة داخل السيستم.",
      en: "Manage leads, opportunities, quotations and products from the full Odoo interface inside the system.",
    },
  },
];

export default function CrmSectionPage() {
  return (
    <DepartmentSectionPage
      badge="CRM"
      title={{ ar: "CRM", en: "CRM Workspace" }}
      subtitle={{
        ar: "نظام إدارة علاقات العملاء Odoo — العملاء المحتملين، الفرص، العروض، والمنتجات.",
        en: "Odoo CRM — leads, opportunities, quotations, and products.",
      }}
      tone="violet"
      modules={modules}
    />
  );
}
