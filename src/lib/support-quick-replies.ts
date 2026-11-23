/**
 * Technical Support's ready-made replies (the "ردود جاهزة" button in the support
 * inbox, or "/" at the start of a message).
 *
 * The titles are the shortcuts the team already uses on the support phone's
 * WhatsApp Business, kept exactly, so "/mirror" finds what they expect. The texts
 * are the team's own wording: copied from the phone's quick-reply list, and, where
 * that screenshot cut a text off, taken from the copy support actually sent from
 * the line (2026-11-22). Line breaks are kept as the team sends them.
 *
 * To change a reply, edit it here and deploy.
 */
export type QuickReply = { key: string; title: string; text: string };

export const SUPPORT_QUICK_REPLIES: QuickReply[] = [
  {
    key: "greeting",
    title: "تحية",
    text: "السلام عليكم ورحمة الله وبركاته معك الدعم الفني لبيردي كيف اقدر اساعدك",
  },
  {
    key: "morning",
    title: "صباح",
    text: "صباح الخير .. معك الدعم الفني لبيردي كيف اقدر اساعدك",
  },
  {
    key: "evening",
    title: "مساء",
    text: "مساء الخير .. معك الدعم الفني لبيردي كيف اقدر اساعدك",
  },
  {
    key: "device-kind",
    title: "Device Kind",
    text: "عليكم السلام ورحمة الله وبركاته معك الدعم الفني لبيردي ممكن تخبرني نوع الجهاز داش كام يركب ع الزجاج ام مراه بكاميرا",
  },
  {
    key: "mirror",
    title: "mirror",
    text: "احتاج صورة للمرايا والسيارة شغالة موضح فيها علامة الابراج حق الشبكة",
  },
  {
    key: "dashcam",
    title: "Dashcam",
    text: "احتاج صورة للداش كام من عند اللمبات والسيارة شغالة",
  },
  {
    key: "internet-issue",
    title: "Internet issue",
    text: "لمبة الانترنت حق ال4G الزرقاء مش منورة كدا فيه اشكالية بالانترنت نحتاج نخرج الشريحة ونضعها بالجوال ونفتح فيديو من اليوتيوب لنتأكد من الانترنت",
  },
  {
    key: "multi-sim",
    title: "متعدده",
    text: "هاي المشكلة لان الشرايح المتعددة بتسوي مشاكل مع معظم العملاء الافضل اننا نوفر شريحة منفصلة خاصة بالجهاز لحاله لان توزيع الانترنت بيأثر علي كفاءة الجهاز وكحل مؤقت بتقدر تشيل الشريحة وتركبها مرة اخري الامور بترجع تمام",
  },
  {
    key: "maintenance",
    title: "صيانة",
    text: "استاذنك *الاسم ثلاثي* لوكيشن من خرايط قوقل ورقم الشراء او الفاتورة",
  },
  {
    key: "transfer",
    title: "نقل",
    text: "استاذنك الاسم ثلاثي\nواللوكاشن من خرايط قوقل\nورقم الشراء او الفاتورة\nوبتكون فيه تكلفة 150 ريال للنقل",
  },
  {
    key: "technician",
    title: "فني",
    text: "تمام استاذي راح يتواصل معك الفني لتحديد موعد\nالطلب بياخد من يوم ل 3 ايام عمل .. شكرا لاستخدامك بيردي",
  },
  {
    key: "ip",
    title: "IP",
    text: "94.130.13.223 167.235.200.148 35.158.203.200",
  },
  {
    key: "mirror-power-on",
    title: "mirror power on",
    text: "في زر اسفل المرايا استاذنك تضغط عليه ضغطة مطولة او ضغطتين متتاليتين",
  },
  {
    key: "greeting-reply",
    title: "رد تحية",
    text: "عليكم السلام ورحمة الله وبركاته",
  },
  {
    key: "field-vs-remote",
    title: "الفني والدعم الفني",
    text:
      "*الدعم الفني (انحن)*: مهمتي أحل لحضرتك المشكلة عن بُعد وبشكل فوري من خلال خطوات بسيطة تنفذها بنفسك او انا بنفذها من خلال السيستم ، والخدمة بتكون مجانية بالكامل وده بيوفر عليك وقت انتظار الصيانة وزيارات الفنيين.\n" +
      "*الفني الميداني*: بيتدخل في المشاكل التقنية اللي بتحتاج فحص يدوي أو تدخل مباشر على أرض الواقع لا يمكن حلها عن بُعد.",
  },
  {
    key: "review",
    title: "review",
    text: "اذا ساعدتك بشكل مناسب و للتعبير عن رضائك عن خدمة الدعم الفني لبيردي\nيسعدنا تقييمك لخدمتنا علي هذا الرابط 🌹\nhttps://maps.app.goo.gl/cpFMn382SkZjNjAk8",
  },
  {
    key: "out-of-warranty",
    title: "خارج الضمان",
    text: "حابب اخبرك ان راح تكون في تكلفة 100 ريال لان الجهاز خارج الضمان",
  },
];

/** Replies whose title or text holds the query (the "/" search in the composer). */
export function searchQuickReplies(query: string): QuickReply[] {
  const q = query.trim().toLowerCase();
  if (!q) return SUPPORT_QUICK_REPLIES;
  return SUPPORT_QUICK_REPLIES.filter(
    (r) => r.title.toLowerCase().includes(q) || r.text.toLowerCase().includes(q),
  );
}
