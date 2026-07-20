export type CoreBillingProvider = {
  id: string;
  name: string;
  name_ar: string;
  abbreviation: string;
  currency: "EGP" | "USD" | "EUR" | "SAR";
  /** Existing custom workspace; otherwise uses unified provider page */
  customHref?: string;
};

export const CORE_BILLING_PROVIDERS: CoreBillingProvider[] = [
  { id: "hetzner", name: "Hetzner", name_ar: "هيتزنر", abbreviation: "H", currency: "EUR", customHref: "/dashboard/invoices/service-invoices/hetzner" },
  { id: "adobe", name: "Adobe", name_ar: "أدوبي", abbreviation: "A", currency: "USD", customHref: "/invoices/service-invoices/adobe" },
  { id: "namecheap", name: "Name.com", name_ar: "نيم.كوم", abbreviation: "N", currency: "USD", customHref: "/invoices/service-invoices/name-com" },
  { id: "sendgrid", name: "Sendgrid-Twilio", name_ar: "سيند جريد-تويليو", abbreviation: "S", currency: "USD" },
  { id: "oursms", name: "OurSMS KSA", name_ar: "أور اس ام اس", abbreviation: "OK", currency: "SAR", customHref: "/invoices/service-invoices/oursms-ksa" },
  { id: "respond", name: "Omnichannel Platform", name_ar: "منصة المحادثات", abbreviation: "OM", currency: "USD" },
  { id: "vercel", name: "Vercel", name_ar: "فيرسيل", abbreviation: "V", currency: "USD" },
  { id: "cloudflare", name: "Cloud Flare", name_ar: "كلاود فلير", abbreviation: "CF", currency: "USD" },
  { id: "figma", name: "Figma", name_ar: "فيجما", abbreviation: "F", currency: "USD" },
  { id: "chatgpt", name: "ChatGPT", name_ar: "شات جي بي تي", abbreviation: "C", currency: "USD" },
  { id: "stc", name: "STC KSA", name_ar: "اس تي سي", abbreviation: "SK", currency: "SAR" },
  {
    id: "vodafone",
    name: "Vodafone Business Bill",
    name_ar: "فودافون بزنس",
    abbreviation: "VB",
    currency: "EGP",
    customHref: "/invoices/service-invoices/vodafone-business-bill",
  },
  { id: "gsuite", name: "Google Suite", name_ar: "جوجل سويت", abbreviation: "GS", currency: "USD" },
  { id: "google100gb", name: "Google one 100GB", name_ar: "جوجل ون 100 جيجا", abbreviation: "GO", currency: "EGP" },
  { id: "gemini", name: "Google Gemini", name_ar: "جوجل جيميني", abbreviation: "GG", currency: "USD" },
  { id: "veo3", name: "Google VEO3 مؤثر", name_ar: "جوجل فيو3", abbreviation: "V3", currency: "SAR" },
  { id: "elevenlabs", name: "ElevenLabs", name_ar: "إليفن لابس", abbreviation: "E", currency: "USD" },
  { id: "lebara", name: "Lebara E-SIM", name_ar: "ليبارا إي سيم", abbreviation: "LE", currency: "EGP" },
  { id: "whysms", name: "WhySMS", name_ar: "واي اس ام اس", abbreviation: "W", currency: "EGP" },
  { id: "cloud-code", name: "Cloud Code", name_ar: "كلاود كود", abbreviation: "CC", currency: "USD" },
  { id: "cursor", name: "Cursor", name_ar: "كرسر", abbreviation: "CU", currency: "USD" },
  { id: "redis", name: "Redis", name_ar: "ريديس", abbreviation: "RD", currency: "USD" },
  { id: "freepik", name: "Freepik", name_ar: "فريبيك", abbreviation: "FP", currency: "USD" },
  { id: "meta-developer", name: "Meta Developer", name_ar: "ميتا ديفيلوبر", abbreviation: "MD", currency: "USD" },
  { id: "google-firebase", name: "Google Firebase", name_ar: "جوجل فايربيس", abbreviation: "GF", currency: "USD" },
  { id: "google-play-console", name: "Google Play Console", name_ar: "جوجل بلاي كونسول", abbreviation: "GP", currency: "USD" },
  { id: "apple-developer", name: "Apple Developer", name_ar: "أبل ديفيلوبر", abbreviation: "AD", currency: "USD" },
  { id: "no-ip", name: "No-IP", name_ar: "نو آي بي", abbreviation: "NI", currency: "USD" },
];

export const PROVIDER_BILLING_BUCKET = "provider-billing-invoices";

export function getCoreBillingProvider(id: string) {
  return CORE_BILLING_PROVIDERS.find((item) => item.id === id) ?? null;
}

export function getCoreBillingProviderHref(id: string) {
  const provider = getCoreBillingProvider(id);
  if (!provider) return `/dashboard/invoices/providers/${id}`;
  if (provider.customHref) return provider.customHref;
  return `/dashboard/invoices/providers/${provider.id}`;
}
