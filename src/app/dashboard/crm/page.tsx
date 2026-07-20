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
    hiddenForUsernames: ["m_518"],
  },
  {
    href: "/dashboard/crm/call-center-agents",
    badge: "AGENTS",
    icon: "users",
    title: { ar: "إدارة موظفي الكول سنتر", en: "Call-Center Agents" },
    description: {
      ar: "أضف موظف جديد بضغطة — النظام يولّد اليوزر والباسورد تلقائياً من الإيميل ويربطه فوراً بالكول سنتر والواتساب.",
      en: "Add an agent in one click — the system auto-generates the username & password from the email and wires them into the call center and inbox.",
    },
  },
  {
    href: "/dashboard/crm/whatsapp-numbers",
    badge: "WHATSAPP NUMBERS",
    icon: "phone",
    title: { ar: "توصيل أرقام الواتساب", en: "WhatsApp Numbers" },
    description: {
      ar: "وصّل أرقام واتساب (مصر/السعودية/الإمارات) عبر مسح QR — وتابع حالة كل رقم لحظياً.",
      en: "Connect WhatsApp numbers (Egypt/KSA/UAE) via QR scan — and track each number's status live.",
    },
  },
  {
    href: "/dashboard/crm/campaigns",
    badge: "CAMPAIGNS",
    icon: "messages",
    title: { ar: "حملات الواتساب", en: "WhatsApp Campaigns" },
    description: {
      ar: "إرسال حملات مجدولة بحدود آمنة ضد البلوك — فلترة الأرقام الباردة، تنويع النصوص، وتأخير عشوائي.",
      en: "Paced, anti-ban campaigns — cold-number filtering, message variation, and random delays.",
    },
  },
  {
    href: "/dashboard/crm/omnichannel-inbox",
    badge: "MEGACHAT",
    icon: "messages",
    title: { ar: "MegaChat", en: "MegaChat" },
    description: {
      ar: "صندوق وارد موحّد لكل قنوات المحادثة (واتساب والمزيد) مع تعيين المحادثات للموظفين والرد المباشر.",
      en: "A unified inbox for every conversation channel (WhatsApp and more) with agent assignment and direct replies.",
    },
  },
  {
    href: "/dashboard/birdie-support",
    badge: "BIRDIE TECH SUPPORT",
    icon: "headphones",
    title: { ar: "الدعم الفني — بيردي", en: "Birdie Tech. Support" },
    description: {
      ar: "محادثات الدعم الفني على الرقم السعودي المخصص — مرئية لفريق الدعم فقط ومعزولة عن باقي المنتجات.",
      en: "Technical-support chats on the dedicated Saudi number — visible to the support team only, isolated from every other line.",
    },
  },
  {
    href: "/dashboard/moderation",
    badge: "MODERATION",
    icon: "shield",
    title: { ar: "الموديريشن", en: "Moderation" },
    description: {
      ar: "فريق الموديريشن — بيع بيردي وميليسا عبر الواتساب بدون مكالمات، بمتابعة مستقلة للّيدز والمبيعات.",
      en: "Moderation team — sell Birdie & Melsya over WhatsApp (no calls), with independent lead & sales tracking.",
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
