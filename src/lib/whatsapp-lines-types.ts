/**
 * The contract between the manager's Lines page (components/whatsapp-lines-board.tsx) and
 * /api/call-center/whatsapp-lines/** (lib/whatsapp-lines-board.ts). Types only, so the client
 * bundle never pulls in server code.
 */

/** What the page shows for a line, judged from what actually works, never from "open" alone. */
export type LineHealth =
  /** Linked and answering over its live WhatsApp connection (or Meta says CONNECTED). */
  | "connected"
  /** Linked and alive, but no customer has written for unusually long (a busy line gone quiet). */
  | "quiet"
  /** Not linked any more (WhatsApp logged the device out, or the link was never finished): re-link it. */
  | "needs_relink"
  /** Evolution still calls it "open" but its connection does not answer: only the admin's restart helps. */
  | "stuck"
  /** Could not be checked right now (Evolution or Meta did not answer). */
  | "unknown"
  /** A Cloud number Meta reports as not connected, or that our token cannot reach. */
  | "meta_problem";

export type LineKind = "evolution" | "cloud";

export type LineRow = {
  key: string;
  kind: LineKind;
  /** Arabic display name, e.g. "بيردي ريسبوند". */
  label: string;
  brand: string;
  /** "+966 59 549 0006" style, or null when unknown. */
  number: string | null;
  logo: string | null;
  health: LineHealth;
  /** One short Arabic/English sentence explaining `health`. */
  noteAr: string;
  noteEn: string;
  /** Start of the current connected (or disconnected) stretch — the counter runs from here. */
  since: string | null;
  /** True when `since` marks the start of an outage (the counter then reads "disconnected for"). */
  sinceIsOutage: boolean;
  /** Where `since` came from, so the page can say so honestly. */
  sinceSource: "observed" | "last_link" | "first_message" | "last_message" | null;
  lastCustomerMessageAt: string | null;
  /** Live probe over the line's own WhatsApp connection, in ms (Evolution lines). */
  probeMs: number | null;
  /** Meta's view (Cloud lines). */
  quality: string | null;
  replyOnly: boolean;
  agents: number;
  /** The page may offer "re-link" for this line (an Evolution line that is really not linked). */
  canRelink: boolean;
  /** The number now linked differs from the one this line had before. */
  wrongNumber: { expected: string; got: string; at: string } | null;
};

export type LinesBoardResponse = {
  ok: true;
  checkedAt: string;
  lines: LineRow[];
  /** The admin (owner) also gets the "add a line from Meta" section. */
  isOwner: boolean;
};

/* ---------------------------------- re-link ------------------------------------ */

export type RelinkStartRequest = { line: string; mode: "qr" | "code" };

export type RelinkState = {
  ok: true;
  line: string;
  /** connecting = waiting for the scan; connected = done; expired = the codes ran out, start again. */
  phase: "connecting" | "connected" | "expired";
  /** data:image/png;base64,... — refreshed by polling every few seconds. */
  qr: string | null;
  /** 8-character code for "Link with phone number instead". */
  pairingCode: string | null;
  /** The number that must be linked on this line, so the person can check the phone. */
  expectedNumber: string | null;
  /** After the scan: the number that was actually linked. */
  linkedNumber: string | null;
  wrongNumber: boolean;
};

/* ------------------------------- Meta (owner only) ------------------------------ */

export type MetaNumber = {
  phone_number_id: string;
  waba_id: string;
  waba_name: string | null;
  display_phone_number: string;
  verified_name: string | null;
  /** CONNECTED, PENDING, DISCONNECTED, ... as Meta reports it. */
  status: string | null;
  quality_rating: string | null;
  name_status: string | null;
  platform_type: string | null;
  /** Number also lives on the WhatsApp Business app on a phone (Coexistence). */
  is_on_biz_app: boolean | null;
  /** Already registered in this system (under this key). */
  addedAs: string | null;
};

export type MetaDiscoverResponse = { ok: true; numbers: MetaNumber[]; wabaErrors: string[] };

export type MetaAddRequest = {
  phone_number_id: string;
  waba_id: string;
  brand: "birdie" | "melsya" | "sanad" | "uae";
  country: "SA" | "EG" | "AE";
  label: string;
  distribute_to: string[];
  replies_only: boolean;
  /** Meta's two-step verification PIN: needed only when the number is not registered yet. */
  pin?: string;
  /** From Embedded Signup (a number in ANOTHER Meta business): exchanged server-side for its own token. */
  signupCode?: string;
};

export type MetaAddResponse = {
  ok: true;
  key: string;
  registered: boolean;
  subscribed: boolean;
  usesOwnToken: boolean;
};
