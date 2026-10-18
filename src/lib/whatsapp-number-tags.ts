/**
 * The short tag that says WHICH of our numbers a conversation or a message
 * belongs to.
 *
 * This exists because a sales thread is keyed by PHONE ALONE: the history route
 * fetches every message for a customer's number regardless of which of our lines
 * it arrived on, and merges them into one chronological thread. That is the right
 * behaviour — an agent wants the whole relationship in one place, and a customer
 * who switches lines must not look like two people. But it means a merged thread
 * silently mixes lines, and without a tag an agent reading it cannot tell which
 * number a message came in on, nor reply on the right one.
 *
 * Only lines that genuinely need calling out get a tag. Every other number
 * returns null and renders exactly as it does today, so adding a line here is
 * the only way to change what agents see.
 *
 * Client-safe on purpose: no fs, no env, no Supabase. The inbox API already
 * returns `instance` per conversation and `raw_payload.instance` per message, so
 * both the web app and the mobile app can tag from data they already hold.
 */

export type NumberTag = {
  /** The chip's text. Short — it sits inline next to a name or a timestamp. */
  label: string;
  /** Longer text for a title/tooltip, so the chip can stay short. */
  title: string;
  /**
   * Which palette to draw. Kept abstract rather than naming colours: the web and
   * the mobile app style it their own way, and neither should hardcode a line.
   */
  tone: "new";
};

/**
 * instance key -> tag. The key is the `instance` column value, which for Cloud
 * API numbers is the `key` field in .data/cloud-numbers.json.
 */
const TAGS: Readonly<Record<string, NumberTag>> = {
  // +966 59 549 0006 — the line migrated off respond.io. Tagged because its
  // history arrived from another system and its conversations merge into threads
  // that already existed on the older Birdie number.
  birdie_respond: {
    label: "الرقم الجديد",
    title: "وصلت على الرقم الجديد +966 59 549 0006",
    tone: "new",
  },
};

/** The tag for a line, or null when the line needs no calling out. */
export function numberTag(instance: unknown): NumberTag | null {
  const key = String(instance ?? "").trim().toLowerCase();
  if (!key) return null;
  return TAGS[key] ?? null;
}

/** Does this line carry a tag? Cheaper than numberTag when only the test matters. */
export function hasNumberTag(instance: unknown): boolean {
  return numberTag(instance) !== null;
}
