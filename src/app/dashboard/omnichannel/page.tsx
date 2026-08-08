import { DepartmentSectionPage, type DepartmentModule } from "@/components/department-section-page";

const modules: DepartmentModule[] = [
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
    href: "/dashboard/crm/whatsapp-numbers",
    badge: "WHATSAPP NUMBERS",
    icon: "phone",
    title: { ar: "توصيل أرقام الواتساب", en: "WhatsApp Numbers" },
    description: {
      ar: "وصّل أرقام واتساب (مصر/السعودية/الإمارات) وتابع حالة كل رقم لحظياً — عادي ورسمي.",
      en: "Connect WhatsApp numbers (Egypt/KSA/UAE) and track each number's status live — unofficial and official.",
    },
  },
  {
    href: "/dashboard/crm/campaigns",
    badge: "CAMPAIGNS",
    icon: "messages",
    title: { ar: "حملات الواتساب", en: "WhatsApp Campaigns" },
    description: {
      ar: "إرسال حملات مجدولة بحدود آمنة ضد البلوك — فلترة الأرقام الباردة، تنويع النصوص، وقوالب معتمدة.",
      en: "Paced, anti-ban campaigns — cold-number filtering, message variation, and approved templates.",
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
    href: "/dashboard/call-center/manager",
    badge: "CALL CENTER MANAGER",
    icon: "monitoring",
    title: { ar: "لوحة مدير الكول سنتر", en: "Call Center Manager" },
    description: {
      ar: "لوحة المدير الشاملة — مؤشرات الأداء، اللوحة المباشرة، سجل المكالمات، التسجيلات، إدارة الأجنت، وتحكّم الواتساب في مكان واحد.",
      en: "The all-in-one manager dashboard — KPIs, live board, call log, recordings, agent management, and WhatsApp control in one place.",
    },
  },
];

export default function OmnichannelSectionPage() {
  return (
    <DepartmentSectionPage
      badge="Omnichannel"
      title={{ ar: "قنوات التواصل", en: "Omnichannel Workspace" }}
      subtitle={{
        ar: "كل قنوات المحادثة والمبيعات والدعم في مكان واحد — واتساب، صندوق موحّد، حملات، موديريشن ودعم فني.",
        en: "Every conversation, sales, and support channel in one place — WhatsApp, a unified inbox, campaigns, moderation, and tech support.",
      }}
      tone="emerald"
      modules={modules}
    />
  );
}
