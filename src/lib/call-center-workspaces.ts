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

export function normalizeCallCenterBrand(value: unknown): CallCenterBrand {
  return String(value || "").toLowerCase().trim() === "birdie" ? "birdie" : "sanad";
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
