import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
  {
    href: "/dashboard/employees",
    badge: "EMPLOYEES",
    icon: "users",
    title: { ar: "الموظفون", en: "Employees" },
    description: {
      ar: "إدارة بيانات الموظفين، الحسابات، الملفات، وربطهم بالأقسام.",
      en: "Manage employee records, accounts, profiles, and department mapping.",
    },
  },
  {
    href: "/dashboard/departments",
    badge: "STRUCTURE",
    icon: "building",
    title: { ar: "الأقسام", en: "Departments" },
    description: {
      ar: "إدارة الهيكل الإداري والأقسام الداخلية وتوزيع الموظفين.",
      en: "Manage organization structure, internal departments, and employee distribution.",
    },
  },
];

export default function HrSectionPage() {
  return (
    <DepartmentSectionPage
      badge="Human Resources"
      title={{ ar: "قسم الموارد البشرية", en: "Human Resources Workspace" }}
      subtitle={{
        ar: "مساحة مستقلة للموارد البشرية تشمل الموظفين والهيكل الإداري فقط بدون تداخل مع IT أو CRM.",
        en: "An independent HR workspace focused on employees and organization structure without overlap with IT or CRM.",
      }}
      tone="emerald"
      modules={modules}
    />
  );
}
