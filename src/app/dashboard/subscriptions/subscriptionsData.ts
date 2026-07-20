export type SubscriptionStatus = "paid" | "pending" | "overdue";

export type SubscriptionCategory =
  | "Creative"
  | "Cloud"
  | "Development"
  | "Telecom"
  | "Marketing"
  | "Billing"
  | "Messaging";

export type SubscriptionInvoice = {
  id: string;
  name: string;
  category: SubscriptionCategory;
  status: SubscriptionStatus;
  renewalDate: string;
};

const categoryByName = (name: string): SubscriptionCategory => {
  const normalized = name.toLowerCase();

  if (["adobe", "figma", "google veo3"].some((item) => normalized.includes(item))) {
    return "Creative";
  }

  if (
    ["cloud", "firebase", "contapo", "hetzner", "cloud flare", "google suite", "google one"].some(
      (item) => normalized.includes(item),
    )
  ) {
    return "Cloud";
  }

  if (["atlassian", "cursor", "gemini"].some((item) => normalized.includes(item))) {
    return "Development";
  }

  if (["stc", "vodafone", "we agreement", "zain", "lebara"].some((item) =>
    normalized.includes(item),
  )) {
    return "Telecom";
  }

  if (["semrrush", "respond"].some((item) => normalized.includes(item))) {
    return "Marketing";
  }

  if (["sms", "sendgrid", "twillo", "oursms", "whysms"].some((item) => normalized.includes(item))) {
    return "Messaging";
  }

  return "Billing";
};

const names = [
  "Adobe",
  "Atlassian",
  "Cloud Flare",
  "Contapo",
  "Cursor",
  "ElevnLaps",
  "Figma",
  "Google Cloud FireBase",
  "Google Gemini",
  "Google one 100GB",
  "Google Suite",
  "Hetzner",
  "Lebara E SIM",
  "Name.com",
  "OurSMS KSA",
  "Omnichannel Platform",
  "Semrrush",
  "Sendgrid-Twillo",
  "SmsMisr",
  "STC KSA",
  "Vodafone Business Bill",
  "WE agreement",
  "WhySMS",
  "Zain",
  "فواتير Google VEO3",
];

export const subscriptionsData: SubscriptionInvoice[] = names.map((name, index) => {
  const statusCycle: SubscriptionStatus[] = ["paid", "pending", "paid", "overdue", "pending"];
  const month = String(((index + 6) % 12) + 1).padStart(2, "0");
  const day = String(((index * 3 + 7) % 25) + 1).padStart(2, "0");

  return {
    id: name.toLowerCase().replace(/[^a-z0-9]+/gi, "-").replace(/(^-|-$)/g, ""),
    name,
    category: categoryByName(name),
    status: statusCycle[index % statusCycle.length],
    renewalDate: `2026-${month}-${day}`,
  };
});
