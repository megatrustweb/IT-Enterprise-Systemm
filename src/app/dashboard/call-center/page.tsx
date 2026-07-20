import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
  {
    href: "/dashboard/crm/call-center-egy-users",
    badge: "SANAD EGYPT",
    icon: "users",
    title: { ar: "كول سنتر مصر سند", en: "Sanad Egypt Call Center" },
    description: {
      ar: "صفحات كول سنتر مصر سند حسب اليوزر والصلاحيات وسير العمل.",
      en: "Review Sanad users, calls, WhatsApp follow-up, and PBX recordings by agent.",
    },
  },
  {
    href: "/dashboard/agent",
    badge: "BIRDIE KSA",
    icon: "headphones",
    title: { ar: "كول سنتر السعودية بيردي", en: "Birdie KSA Call Center" },
    description: {
      ar: "صفحات كول سنتر السعودية بيردي حسب اليوزر ومتابعة العملاء والمكالمات.",
      en: "Birdie KSA call-center pages by username with leads and call follow-up.",
    },
  },
];

export default function CallCenterSectionPage() {
  return (
    <DepartmentSectionPage
      badge="Call Center"
      title={{ ar: "كول سنتر", en: "Call Center Workspace" }}
      subtitle={{
        ar: "مساحة مستقلة للكول سنتر تفصل مصر سند عن السعودية بيردي وتفتح كل تجربة حسب اليوزر.",
        en: "An independent call-center workspace that separates Sanad Egypt from Birdie KSA and opens each experience by user.",
      }}
      tone="blue"
      modules={modules}
    />
  );
}
