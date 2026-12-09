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

/**
 * Evolution instance dedicated to technical support.
 *
 * The original number (+966 50 395 9778, instance "birdie") has been dead since
 * 2026-08-29 — its session could never be revived — so this now points at its
 * replacement, "birdie_support_2". Old conversations tagged instance="birdie" stay
 * exactly where they are (nothing was migrated); they just no longer match this
 * wall, since that line is not coming back. Reachable by phone search if ever
 * needed, just not in the live support inbox by default.
 */
export const SUPPORT_INSTANCE = "birdie_support_2";

/** Team key on call_center_agents.team. */
export const SUPPORT_TEAM = "birdie_support" as const;

/**
 * The agent every UNASSIGNED support conversation is auto-caught by (inbound and
 * on backfill). Overridable with SUPPORT_DEFAULT_AGENT; defaults to Karim (m_4010).
 * autoCatchOwner never overrides an existing owner, so already-assigned chats stay.
 */
export const SUPPORT_DEFAULT_AGENT = (process.env.SUPPORT_DEFAULT_AGENT || "m_4010").toLowerCase();

/** Department name that puts a new agent on the support team (see agents API). */
export const SUPPORT_DEPARTMENT_PATTERN = /birdie\s*tech(nical)?\s*support|الدعم\s*الفني/i;

/** The support workspace page. */
export const SUPPORT_PAGE = "/dashboard/birdie-support";

/**
 * True when a caller asked to send on the support line.
 *
 * Matches ONLY the team key, never SUPPORT_INSTANCE directly — a caller asking to
 * send on "the support line" means the team/queue, and keeping that decision
 * independent of whatever the underlying instance name happens to be is what let
 * this survive the old number dying without a second code path to update.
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
