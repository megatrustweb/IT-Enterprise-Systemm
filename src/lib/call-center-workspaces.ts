export type CallCenterBrand = "sanad" | "birdie";

export type CallCenterWorkspace = {
  brand: CallCenterBrand;
  label: string;
  storagePrefix: string;
};

export const CALL_CENTER_WORKSPACES: Record<CallCenterBrand, CallCenterWorkspace> = {
  sanad: {
    brand: "sanad",
    label: "Sanad Egypt",
    storagePrefix: "call-center:sanad-egy",
  },
  birdie: {
    brand: "birdie",
    label: "Birdie KSA",
    storagePrefix: "call-center:birdie-ksa",
  },
};

/**
 * Lines whose name does not end in a digit, so the suffix strip below cannot
 * recover the brand from them. Without this, "birdie_respond" fell through to
 * "sanad" and every message from the number we brought back from respond.io
 * would have been filed under the Egyptian workspace — invisible to the Birdie
 * team that owns those 10,707 conversations.
 */
const INSTANCE_BRAND_ALIASES: Record<string, CallCenterBrand> = {
  birdie_respond: "birdie",
  // The support line's name doesn't end in a digit either, and its "_support"
  // segment isn't "birdie"/"melsya" so the suffix strip below would also miss it
  // and mis-tag every support message as "sanad". The OLD support instance was
  // just the bare string "birdie" (no strip needed, it matched directly) — this
  // keeps new support messages tagged the same way its history always was.
  birdie_support_2: "birdie",
};

export function normalizeCallCenterBrand(value: unknown): CallCenterBrand {
  const alias = INSTANCE_BRAND_ALIASES[String(value || "").toLowerCase().trim()];
  if (alias) return alias;
  // Accepts a brand OR an Evolution instance name. Pool members carry their base
  // brand ("birdie_2" -> "birdie"); without the suffix strip they used to fall
  // through to "sanad", mis-tagging every message from the extra Saudi numbers.
  // Melsya rides the Saudi/Birdie line.
  const base = String(value || "").toLowerCase().trim().replace(/_\d+$/, "");
  return base === "birdie" || base === "melsya" ? "birdie" : "sanad";
}

export function getCallCenterWorkspace(brand: unknown): CallCenterWorkspace {
  return CALL_CENTER_WORKSPACES[normalizeCallCenterBrand(brand)];
}

export function scopedCallCenterStorageKey(brand: unknown, key: string) {
  return `${getCallCenterWorkspace(brand).storagePrefix}:${key}`;
}

export function getCallCenterBrandFromPathname(pathname: string): CallCenterBrand | null {
  if (pathname.startsWith("/dashboard/agent")) return "birdie";
  if (pathname.startsWith("/dashboard/call-center-ksa")) return "birdie";
  if (pathname.startsWith("/dashboard/call-center-melsya")) return "birdie";
  if (pathname.startsWith("/dashboard/call-center-egy")) return "sanad";
  if (pathname.startsWith("/dashboard/crm/call-center-ksa-users")) return "birdie";
  if (pathname.startsWith("/dashboard/crm/call-center-egy-users")) return "sanad";
  return null;
}

export function getCallCenterBrandFromUsername(username: string | null | undefined) {
  const normalized = username?.toLowerCase().trim();
  if (normalized === "m_5000") return "birdie" as const;
  if (normalized === "m_4058" || normalized === "m_748") return "sanad" as const;
  return null;
}
