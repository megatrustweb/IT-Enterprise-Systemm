/**
 * Birdie Technical Support — the dedicated support line.
 *
 * The Saudi number running on the Evolution instance below is reserved for technical
 * support. Everything that arrives on it is walled off from the rest of the system:
 * MegaChat, the Moderation workspace and the call-center manager must never see it,
 * and the support team must never see anything else.
 *
 * The wall has two halves, and BOTH are required:
 *   - conversations carry the instance they arrived on (whatsapp_conversations.instance)
 *   - the inbox API decides what to return from the SERVER-SIDE session, never from a
 *     query parameter the browser supplies (see src/lib/session.ts)
 */

import type { SessionPayload } from "@/lib/session";

/** Evolution instance dedicated to technical support (+966 50 395 9778). */
export const SUPPORT_INSTANCE = "birdie";

/** Team key on call_center_agents.team. */
export const SUPPORT_TEAM = "birdie_support" as const;

/** Department name that puts a new agent on the support team (see agents API). */
export const SUPPORT_DEPARTMENT_PATTERN = /birdie\s*tech(nical)?\s*support|الدعم\s*الفني/i;

/** The support workspace page. */
export const SUPPORT_PAGE = "/dashboard/birdie-support";

/**
 * True when a caller asked to send on the support line.
 *
 * Matches ONLY the team key. It deliberately does not accept the instance name:
 * that is the string "birdie", which is also the Birdie SALES brand, so accepting
 * it would route every Birdie sales reply out through the support number.
 */
export function isSupportSendLine(value: unknown): boolean {
  return String(value || "").trim().toLowerCase() === SUPPORT_TEAM;
}

/** True when a conversation/message belongs to the support line. */
export function isSupportInstance(instance: unknown): boolean {
  return String(instance || "").trim().toLowerCase() === SUPPORT_INSTANCE;
}

/** True when an agent record belongs to the support team. */
export function isSupportTeam(team: unknown): boolean {
  return String(team || "").trim().toLowerCase() === SUPPORT_TEAM;
}

/**
 * May this caller read the support line? The single source of truth for that
 * decision — every route that can surface support content must ask this, and must
 * ask it about a VERIFIED session, never about a request parameter.
 *
 * Two identities qualify: a member of the support team, and the system owner who
 * administers it. The call-center manager deliberately does not.
 */
export function canReadSupport(session: SessionPayload | null): boolean {
  if (!session) return false;
  if (isSupportTeam(session.t)) return true;
  return String(session.r || "").toLowerCase() === "admin";
}
