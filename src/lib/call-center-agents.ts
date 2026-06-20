export type CallCenterAgentProfile = {
  username: string;
  displayName: string;
  suiteCrmUserId: string | null;
  extension: string;
};

export const CALL_CENTER_AGENT_PROFILES: Record<string, CallCenterAgentProfile> = {
  m_5000: {
    username: "m_5000",
    displayName: "Noura Raafat",
    suiteCrmUserId: "1b486929-d514-01ae-0141-6a36a5c7e935",
    extension: "10012",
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
      String(input.suiteCrmUserId || "").trim() ||
      registryProfile?.suiteCrmUserId ||
      null,
    extension:
      String(input.extension || "").trim() ||
      registryProfile?.extension ||
      "",
  };
}
