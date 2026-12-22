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
  tone: "new" | "brand";
  /**
   * An actual brand logo to draw instead of (or alongside) the tone's icon —
   * for a different BRAND's number living in the same shared inbox, a colour
   * chip alone isn't enough: agents need the real mark at a glance. A public
   * path under /Logos, same ones already used across the app (login page,
   * call-center workspace, departments page).
   */
  logo?: string;
  /**
   * An explicit accent colour (hex) for the chip, used by lines whose mark is set
   * at link time rather than hardcoded here — the moderation backup lines, where
   * each of an agent's six lines gets its own colour so she can tell a merged
   * thread apart. Static brand tags leave this unset and keep their palette.
   */
  color?: string;
};

/**
 * instance key -> tag. The key is the `instance` column value, which for Cloud
 * API numbers is the `key` field in .data/cloud-numbers.json.
 */
const TAGS: Readonly<Record<string, NumberTag>> = {
  // Every customer-facing line carries its brand (owner's decision, 2026-11-19):
  // agents asked to see at a glance which brand each incoming message belongs to.
  // +966 57 362 5009 — Birdie's official Cloud number.
  birdie_sa: {
    label: "بيردي",
    title: "وصلت على رقم بيردي الرسمي +966 57 362 5009",
    tone: "brand",
    logo: "/Logos/Birdie.jpg",
  },
  // +966 59 549 0006 — the Birdie line migrated off respond.io. Its own label,
  // because its threads merge with the official number's and agents must still
  // tell the two lines apart.
  birdie_respond: {
    label: "بيردي ريسبوند",
    title: "وصلت على رقم بيردي ريسبوند +966 59 549 0006",
    tone: "brand",
    logo: "/Logos/Birdie.jpg",
  },
  // +971 54 494 9408 — Melsya's own number sharing the same Birdie-staffed
  // inbox. Tagged with Melsya's real logo (not just a colour) because the
  // whole point is telling a DIFFERENT BRAND's customer apart from Birdie's at
  // a glance, not just a different line of the same brand.
  melsya_2: {
    label: "ميلسا",
    title: "وصلت من رقم ميلسا +971 54 494 9408",
    tone: "brand",
    logo: "/Logos/Melsya.jpg",
  },
  // +966 53 767 6715 — Melsya's official Cloud number.
  melsya_sa: {
    label: "ميلسا",
    title: "وصلت على رقم ميلسا الرسمي +966 53 767 6715",
    tone: "brand",
    logo: "/Logos/Melsya.jpg",
  },
  // +971 58 671 3309 — Mismon (the lotus from its logo, cropped to fit the chip).
  mismon: {
    label: "مس مون",
    title: "وصلت على رقم مس مون +971 58 671 3309",
    tone: "brand",
    logo: "/Logos/Mismon.png",
  },
  // +20 108 080 5821 — Iboria.
  iboria: {
    label: "إيبوريا",
    title: "وصلت على رقم إيبوريا +20 108 080 5821",
    tone: "brand",
    logo: "/Logos/Iboria.png",
  },
};

/**
 * Tags that are not hardcoded above because they are created at runtime — the
 * moderation backup lines, whose label/colour are set when the line is linked.
 * The server knows them (from .data/evolution-lines.json); the client hydrates
 * this registry once from the inbox API (registerNumberTags) so the chip can draw
 * them with no fs/env in this client-safe module. Static TAGS always win.
 */
let DYNAMIC_TAGS: Readonly<Record<string, NumberTag>> = {};

/** Merge runtime line tags in (client: from the inbox API; server: optional). */
export function registerNumberTags(map: Record<string, NumberTag> | null | undefined): void {
  if (!map || typeof map !== "object") return;
  const next: Record<string, NumberTag> = { ...DYNAMIC_TAGS };
  for (const [k, v] of Object.entries(map)) {
    const key = String(k ?? "").trim().toLowerCase();
    if (key && v && typeof v === "object" && typeof v.label === "string") next[key] = v;
  }
  DYNAMIC_TAGS = next;
}

/** The tag for a line, or null when the line needs no calling out. */
export function numberTag(instance: unknown): NumberTag | null {
  const key = String(instance ?? "").trim().toLowerCase();
  if (!key) return null;
  return TAGS[key] ?? DYNAMIC_TAGS[key] ?? null;
}

/** Does this line carry a tag? Cheaper than numberTag when only the test matters. */
export function hasNumberTag(instance: unknown): boolean {
  return numberTag(instance) !== null;
}

/**
 * instance key -> its REAL commercial brand, for display ("whose customer is
 * this"). Deliberately separate from normalizeCallCenterBrand in
 * call-center-workspaces.ts, which routes Melsya's numbers into the Birdie
 * WORKSPACE on purpose — right for which team's inbox a chat appears in, wrong
 * for telling an agent which brand actually owns this customer right now.
 */
const INSTANCE_BRAND: Readonly<Record<string, string>> = {
  melsya_2: "melsya",
  melsya_sa: "melsya",
  birdie_respond: "birdie",
  birdie_sa: "birdie",
};

/** The real brand for a line, or null when the instance is unrecognized. */
export function realBrandForInstance(instance: unknown): string | null {
  const key = String(instance ?? "").trim().toLowerCase();
  if (!key) return null;
  if (INSTANCE_BRAND[key]) return INSTANCE_BRAND[key];
  const base = key.replace(/_\d+$/, "");
  if (base === "sanad" || base === "birdie" || base === "uae") return base;
  return null;
}
