import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
  {
    href: "/dashboard/call-center/manager",
    badge: "MANAGER",
    icon: "users",
    title: { ar: "لوحة مدير الكول سنتر", en: "Call Center Manager" },
    description: {
      ar: "نظرة شاملة على كل الوكلاء والمناطق والمنتجات: مؤشرات، ليدر بورد، مبيعات أودو، وتحكم كامل.",
      en: "One overview of all agents, regions and products: KPIs, leaderboard, Odoo sales, and full control.",
    },
  },
  {
    href: "/dashboard/crm/call-center-egy-users",
    badge: "SANAD EGYPT",
    icon: "users",
    title: { ar: "كول سنتر مصر — سند", en: "Sanad Egypt Call Center" },
    description: {
      ar: "يوزرات ومكالمات كول سنتر مصر سند مع متابعة الواتساب وتسجيلات الـ PBX حسب كل موظف.",
      en: "Sanad Egypt users, calls, WhatsApp follow-up, and PBX recordings by agent.",
    },
    hiddenForUsernames: ["m_518"],
  },
  {
    href: "/dashboard/agent",
    badge: "BIRDIE KSA",
    icon: "headphones",
    title: { ar: "كول سنتر السعودية — بيردي", en: "Birdie KSA Call Center" },
    description: {
      ar: "صفحات كول سنتر السعودية بيردي حسب اليوزر ومتابعة العملاء والمكالمات.",
      en: "Birdie KSA call-center pages by username with leads and call follow-up.",
    },
    hiddenForUsernames: ["m_518"],
  },
  {
    href: "/dashboard/crm/call-center-ksa-users",
    badge: "BIRDIE USERS",
    icon: "users",
    title: { ar: "يوزرات كول سنتر بيردي", en: "Birdie KSA Users" },
    description: {
      ar: "تحكم في يوزرات كول سنتر السعودية بيردي مع عرض البيانات والامتدادات وحالة كل مستخدم.",
      en: "Control Birdie KSA call-center users with visible data, extensions, and status.",
    },
    hiddenForUsernames: ["m_518"],
  },
  {
    href: "/dashboard/crm/call-center-agents",
    badge: "AGENTS",
    icon: "users",
    title: { ar: "إدارة موظفي الكول سنتر", en: "Call-Center Agents" },
    description: {
      ar: "أضف موظف جديد بضغطة — النظام يولّد اليوزر والباسورد تلقائياً من الإيميل ويربطه فوراً بالكول سنتر والواتساب.",
      en: "Add an agent in one click — the system auto-generates the username & password and wires them into the call center and inbox.",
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
    hiddenForUsernames: ["m_518"],
  },
];

export default function CallCenterSectionPage() {
  return (
    <DepartmentSectionPage
      badge="Call Center"
      title={{ ar: "كول سنتر", en: "Call Center Workspace" }}
      subtitle={{
        ar: "مساحة مستقلة للكول سنتر تفصل مصر سند عن السعودية بيردي، وتدير الموظفين والخطوط من مكان واحد.",
        en: "An independent call-center workspace that separates Sanad Egypt from Birdie KSA and manages agents and lines from one place.",
      }}
      tone="blue"
      modules={modules}
    />
  );
}
