export type CallCenterAgentProfile = {
  username: string;
  displayName: string;
  suiteCrmUserId: string | null;
  suiteCrmAssignedAliases?: string[];
  extension: string;
};

export const CALL_CENTER_AGENT_PROFILES: Record<string, CallCenterAgentProfile> = {
  m_5000: {
    username: "m_5000",
    displayName: "Noura Raafat",
    suiteCrmUserId: "1b486929-d514-01ae-0141-6a36a5c7e935",
    extension: "60",
  },
  m_4058: {
    username: "m_4058",
    displayName: "Mariam Mohamed",
    suiteCrmUserId: "a163c176-8be0-b7a6-4d65-6a38389a9976",
    suiteCrmAssignedAliases: ["Marim Sanad"],
    extension: "20",
  },
  m_748: {
    username: "m_748",
    displayName: "Esraa Ahmed",
    suiteCrmUserId: "c47dc84e-0cf4-f396-d6ee-6a382241005b",
    extension: "10010",
  },
  m_518: {
    username: "m_518",
    displayName: "Call Center & CRM Manager",
    suiteCrmUserId: null,
    extension: "518",
  },
};

type ResolveAgentProfileInput = {
  username?: string | null;
  displayName?: string | null;
  suiteCrmUserId?: string | null;
  extension?: string | null;
};

export function normalizeAgentUsername(username?: string | null) {
  return String(username || "")
    .trim()
    .toLowerCase();
}

export function resolveCallCenterAgentProfile(input: ResolveAgentProfileInput = {}): CallCenterAgentProfile {
  const normalizedUsername = normalizeAgentUsername(input.username);
  const registryProfile = normalizedUsername ? CALL_CENTER_AGENT_PROFILES[normalizedUsername] : undefined;
  const username = normalizedUsername || registryProfile?.username || "unknown-agent";

  return {
    username,
    displayName:
      String(input.displayName || "").trim() ||
      registryProfile?.displayName ||
      username,
    suiteCrmUserId:
      registryProfile?.suiteCrmUserId ||
      String(input.suiteCrmUserId || "").trim() ||
      null,
    suiteCrmAssignedAliases: registryProfile?.suiteCrmAssignedAliases || [],
    extension:
      registryProfile?.extension ||
      String(input.extension || "").trim() ||
      "",
  };
}
