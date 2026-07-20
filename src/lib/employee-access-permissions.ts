export const EMPLOYEE_ACCESS_ADMIN_PASSWORD = "5608300";

export type ToggleAccessState = {
  enabled: boolean;
  username: string;
};

export type EmployeeAccessPermissions = {
  adc: ToggleAccessState;
  tools: string[];
  openVpn: ToggleAccessState;
  technicalAccessCloud: string[];
  infrastructureAccess: string[];
  socialMedia: string[];
};

export const emptyEmployeeAccessPermissions = (): EmployeeAccessPermissions => ({
  adc: { enabled: false, username: "" },
  tools: [],
  openVpn: { enabled: false, username: "" },
  technicalAccessCloud: [],
  infrastructureAccess: [],
  socialMedia: [],
});

export const TOOLS_OPTIONS = [
  "ChatGPT",
  "Gemini Flow",
  "Figma",
  "Cloud Code",
  "Cursor",
  "Vercel",
  "Redis",
  "Freepik",
  "Adobe Creative Cloud",
] as const;

export const TECHNICAL_ACCESS_CLOUD_OPTIONS = [
  "Hetzner",
  "Cloudflare",
  "GitHub",
  "Google Firebase",
  "Google Play Console",
  "Apple Developer",
] as const;

export const INFRASTRUCTURE_ACCESS_OPTIONS = [
  "Servers",
  "Camera",
  "Firewall",
  "Switches",
  "MikroTik",
  "UniFi Controller",
  "Call Center System",
] as const;

export const SOCIAL_MEDIA_OPTIONS = [
  "Meta Business",
  "Facebook",
  "Instagram",
  "TikTok",
  "Snapchat",
] as const;

export function normalizeEmployeeAccessPermissions(
  value: unknown,
): EmployeeAccessPermissions {
  const base = emptyEmployeeAccessPermissions();
  if (!value || typeof value !== "object") return base;

  const raw = value as Partial<EmployeeAccessPermissions>;

  const normalizeToggle = (input: unknown): ToggleAccessState => {
    if (!input || typeof input !== "object") return { enabled: false, username: "" };
    const toggle = input as Partial<ToggleAccessState>;
    return {
      enabled: Boolean(toggle.enabled),
      username: String(toggle.username || "").trim(),
    };
  };

  const normalizeList = (input: unknown, allowed: readonly string[]) => {
    if (!Array.isArray(input)) return [];
    const allowedSet = new Set(allowed);
    return Array.from(
      new Set(
        input
          .map((item) => String(item || "").trim())
          .filter((item) => item && allowedSet.has(item)),
      ),
    );
  };

  return {
    adc: normalizeToggle(raw.adc),
    tools: normalizeList(raw.tools, TOOLS_OPTIONS),
    openVpn: normalizeToggle(raw.openVpn),
    technicalAccessCloud: normalizeList(
      raw.technicalAccessCloud,
      TECHNICAL_ACCESS_CLOUD_OPTIONS,
    ),
    infrastructureAccess: normalizeList(
      raw.infrastructureAccess,
      INFRASTRUCTURE_ACCESS_OPTIONS,
    ),
    socialMedia: normalizeList(raw.socialMedia, SOCIAL_MEDIA_OPTIONS),
  };
}
