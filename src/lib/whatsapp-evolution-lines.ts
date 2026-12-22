import fs from "node:fs";
import path from "node:path";
import { setListMembership } from "@/lib/data-list-writer";

/**
 * Per-line settings for the numbers linked through Evolution.
 *
 * The Cloud API side has had this since it was built — `.data/cloud-numbers.json`
 * gives every number its brand and its own list of agents. The Evolution side
 * never did: it guessed the brand from the instance name and then distributed
 * brand-wide. That guess is wrong in exactly the case that matters. A Melysa
 * line normalises to the Birdie brand (Melysa rides the Saudi/Birdie workspace),
 * so linking a Melysa number would have handed its leads to all thirteen Birdie
 * agents instead of the three people who actually work that line.
 *
 * This is deliberately a FILE and not code. Adding the next number is a line of
 * JSON and takes effect on the next request — no build, no deploy, no restart.
 * The alternative is editing a constant and waiting out a build on a box where
 * one takes twenty minutes, which is how a number ends up linked but not
 * configured.
 */
export type EvolutionLine = {
  /** The Evolution instance name, and the `instance` stored on every message. */
  key: string;
  /** The product line, as stored and as used to scope distribution. */
  brand: string;
  /**
   * The agents this line's new leads go to, in rotation. Empty or missing means
   * "whoever the brand would normally give it to".
   */
  distribute_to?: string[];
  /**
   * True for a line that may answer but must never open a conversation. Every
   * number brought over from somewhere else starts this way: its customers know
   * that number and no other, so a reply has to leave from it — but a campaign
   * must not reach for a line we are still re-establishing.
   */
  replies_only?: boolean;
  /**
   * True for a line that skips the anti-ban cooldown and daily send cap (same
   * treatment as Technical Support — see isSupportSendLine). For a number that
   * carries real, pre-existing WhatsApp history rather than a cold SIM, those
   * guards exist to slow down exactly the risk this line doesn't have.
   */
  unrestricted?: boolean;
  /**
   * True for a replies-only line whose agents may answer a customer however long
   * ago that customer last wrote. The line still never opens a conversation (the
   * customer must have written on it at least once) and still stays out of every
   * pool; campaigns and automation keep the 24-hour rule. Set for birdie_respond
   * on 2026-11-19, the owner's decision: its messages had been reaching us 10-20
   * hours late, so the 24-hour lock refused replies to customers still waiting.
   */
  free_reply?: boolean;
  /**
   * True for one of the moderation backup lines provisioned from the Moderation
   * Lines page (reem.youssif / dr.nessren). Purely a marker so that page can list
   * and group them; it changes no routing on its own — the line still routes by
   * its own distribute_to like any other.
   */
  moderation?: boolean;
  /**
   * The line's own display mark, set when it is linked, so an agent reading a
   * merged thread can tell at a glance which of her lines a message came in on.
   * `label` is the short chip text, `color` an optional hex accent, `logo` an
   * optional public /Logos path. Only the moderation lines set these today; every
   * other line leaves them unset and renders exactly as before (see numberTag).
   */
  label?: string;
  color?: string;
  logo?: string;
};

const FILE = path.join(process.cwd(), ".data", "evolution-lines.json");

/**
 * What the lines were before this file existed, so a missing or unreadable file
 * cannot quietly change how a live line behaves. `birdie_respond` has been
 * replies-only since it was linked; that stays true whatever happens to the file.
 */
const FALLBACK: EvolutionLine[] = [
  { key: "birdie_respond", brand: "birdie", replies_only: true },
];

let cache: { at: number; mtime: number; lines: EvolutionLine[] } | null = null;

function load(): EvolutionLine[] {
  try {
    const stat = fs.statSync(FILE);
    // Re-read only when the file actually changed, but never trust a cached copy
    // for more than a few seconds: the inbox asks this on every message.
    if (cache && cache.mtime === stat.mtimeMs && Date.now() - cache.at < 5_000) {
      return cache.lines;
    }
    const parsed = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const lines: EvolutionLine[] = Array.isArray(parsed)
      ? parsed
          .filter((l) => l && typeof l.key === "string" && l.key.trim())
          .map((l) => ({
            key: String(l.key).trim().toLowerCase(),
            brand: String(l.brand || "").trim().toLowerCase(),
            distribute_to: Array.isArray(l.distribute_to)
              ? l.distribute_to.map((u: unknown) => String(u).trim().toLowerCase()).filter(Boolean)
              : [],
            replies_only: Boolean(l.replies_only),
            unrestricted: Boolean(l.unrestricted),
            free_reply: Boolean(l.free_reply),
            moderation: Boolean(l.moderation),
            label: typeof l.label === "string" && l.label.trim() ? String(l.label).trim() : undefined,
            color: typeof l.color === "string" && l.color.trim() ? String(l.color).trim() : undefined,
            logo: typeof l.logo === "string" && l.logo.trim() ? String(l.logo).trim() : undefined,
          }))
      : [];
    cache = { at: Date.now(), mtime: stat.mtimeMs, lines };
    return lines;
  } catch {
    // Missing or malformed: fall back rather than silently treating every line as
    // unconfigured, which would send a replies-only number back into the pools.
    return FALLBACK;
  }
}

/** Settings for one line, or null when the line has none. */
export function evolutionLine(key: unknown): EvolutionLine | null {
  const k = String(key ?? "").trim().toLowerCase();
  if (!k) return null;
  return load().find((l) => l.key === k) || FALLBACK.find((l) => l.key === k) || null;
}

/** Every configured line key — what the QR page and the monitor iterate. */
export function evolutionLineKeys(): string[] {
  return Array.from(new Set([...load(), ...FALLBACK].map((l) => l.key)));
}

/** The full path of the lines file — the moderation-lines writer takes the same lock. */
export const EVOLUTION_LINES_FILE = FILE;

/** Every line provisioned as a moderation backup line (moderation: true). */
export function moderationLines(): EvolutionLine[] {
  return load().filter((l) => l.moderation);
}

/** Drop the in-process cache so the next read reflects a line just written. */
export function resetEvolutionLinesCache(): void {
  cache = null;
}

/** The agents a line's new leads should go to, or null for "the brand's own". */
export function evolutionLineAgents(key: unknown): string[] | null {
  const line = evolutionLine(key);
  return line?.distribute_to?.length ? line.distribute_to : null;
}

/** True for a line exempt from the anti-ban cooldown + daily cap (see isSupportSendLine). */
export function isUnrestrictedInstance(key: unknown): boolean {
  return Boolean(evolutionLine(key)?.unrestricted);
}

/** True for a line whose agents' replies have no 24-hour limit (see free_reply). */
export function isFreeReplyInstance(key: unknown): boolean {
  return Boolean(evolutionLine(key)?.free_reply);
}

/**
 * Put one agent on, or take them off, ONE line's distribute_to list (the manager's
 * Agents page). The first code that writes this file: atomic, locked and backed up,
 * it touches nothing but that list, and refuses a line with no list (brand-wide,
 * e.g. birdie_respond) or removing its last agent — see lib/data-list-writer.ts.
 * The cache above is dropped so the next lead already sees the new list.
 */
export async function setEvolutionLineAgent(key: string, username: string, on: boolean) {
  const result = await setListMembership({ file: FILE, backupName: "evolution-lines", key, username, on });
  if (result.ok && result.changed) cache = null;
  return result;
}
