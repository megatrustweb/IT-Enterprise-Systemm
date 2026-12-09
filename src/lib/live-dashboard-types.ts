/**
 * Shapes shared by the Live Dashboard's server (lib/live-dashboard.ts) and its screen
 * (components/live-dashboard.tsx). Nothing here carries a phone number or a message body:
 * the screen needs to know that a customer wrote, on which line, to whom, and from which
 * ad platform -- never what they said or how to reach them.
 */

export type LiveSource = "facebook" | "instagram" | "snapchat";

export type LiveEvent = {
  /** The message id, or a synthetic id for an assignment. */
  id: string;
  /** When it happened (ISO). */
  at: string;
  /** in: a customer wrote · out: we replied · assign: a waiting customer got an agent. */
  kind: "in" | "out" | "assign";
  /** The line's instance key (birdie_sa, mismon...), or "" when the payload did not say. */
  line: string;
  /** birdie | melsya | mismon | iboria | other */
  brand: string;
  /** An opaque per-process key for the customer: stable while the server runs, not reversible. */
  customer: string;
  /** The last three digits, so the agent panel can tell two customers apart. */
  tail: string;
  /** The agent who owns this customer (username), or null while nobody does. */
  owner: string | null;
  /** The ad platform this customer came from, when they came from an ad. */
  source: LiveSource | null;
};

export type LiveLine = { key: string; label: string; brand: string; kind: "cloud" | "evolution" };

export type LiveConversation = {
  customer: string;
  tail: string;
  line: string;
  brand: string;
  source: LiveSource | null;
  /** Seconds the customer has been waiting for a reply, or null when the last word was ours. */
  waitingSec: number | null;
};

export type LiveAgent = {
  username: string;
  name: string;
  /** Customers this agent owns who wrote or were answered in the last 24 hours. */
  open: number;
  /** Of those, how many are waiting for a reply right now. */
  waiting: number;
  conversations: LiveConversation[];
};

export type LiveTeam = { id: string; name: string; color: string; agents: LiveAgent[] };

export type LiveKpis = {
  /** Messages per minute over the last five minutes. */
  inPerMin: number;
  outPerMin: number;
  /** Customers whose last message is theirs (last 12 hours). */
  waiting: number;
  oldestWaitSec: number | null;
  /** Waiting customers that nobody owns yet. */
  unassignedWaiting: number;
  /** Waiting longer than LATE_AFTER_SEC. */
  lateNow: number;
  lateAfterSec: number;
  /** Average time to the first reply, for waits that started in the last 6 hours and were answered. */
  avgFirstReplySec: number | null;
  /** The last 20 minutes, oldest first. */
  perMinuteIn: number[];
  perMinuteOut: number[];
  /** Inbound messages in the last 24 hours, per brand. */
  brandDay: Record<string, number>;
  /** Customers who wrote in the last 24 hours, per ad platform. */
  sourceDay: Record<string, number>;
};

export type LiveSnapshot = {
  at: string;
  lines: LiveLine[];
  teams: LiveTeam[];
  kpis: LiveKpis;
  /** Customers waiting right now with nobody owning them: they start the screen in the orbit. */
  unassigned: LiveConversation[];
};

export type LiveResponse = {
  ok: true;
  serverTime: string;
  /** Pass back as ?cursor= to receive only what happened after these events. */
  cursor: string;
  events: LiveEvent[];
  snapshot?: LiveSnapshot;
};
