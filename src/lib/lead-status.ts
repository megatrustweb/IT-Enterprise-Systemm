/**
 * What a customer said about the offer, recorded by the agent from the chat.
 *
 * Four answers plus the purchase, and no free text for the verdict itself: a text
 * box would give every agent their own wording and leave nothing countable at the
 * end of the month. The note beside it carries the detail in the agent's words.
 *
 * It lives here rather than in the route because a Next.js route file may export
 * only its handlers — anything else fails the build.
 *
 * Deliberately a different axis from the two flags next to it: `hot_lead` is
 * urgency ("ring this one first") and `has_sale` is the outcome. A lead can be
 * interested without being urgent, and urgent without having bought.
 */
export const LEAD_STATUSES = [
  "interested",
  "not_interested",
  "tech_support",
  "cold",
  "purchased",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Short enough to read beside a name in the list; long enough to say why. */
export const LEAD_NOTE_MAX = 160;

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && (LEAD_STATUSES as readonly string[]).includes(value);
}
