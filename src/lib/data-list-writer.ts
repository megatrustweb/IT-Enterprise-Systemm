import { promises as fs, constants as fsConstants, type Stats } from "node:fs";
import path from "node:path";

/**
 * Add or remove ONE username on ONE entry's `distribute_to` list in a line file
 * under .data (cloud-numbers.json, evolution-lines.json).
 *
 * Those two files ARE lead routing: an agent on a line's list gets that line's new
 * customers, and nobody else does. They are also fragile — cloud-numbers.json holds
 * each number's Meta access token, and a broken file stops sending as well as
 * routing. So this writer is deliberately careful, and it is the only code that
 * edits a list:
 *
 *  - Re-reads the file inside the lock, right before writing, and changes nothing
 *    but that one entry's list (order kept, no duplicate of the name added).
 *  - Refuses an entry whose list is empty or missing. An empty list means "every
 *    active agent of the brand" (birdie_respond); adding a name would silently turn
 *    the whole line into a one-person line. For the same reason it refuses to remove
 *    the LAST name, which would turn a hand-picked line into a brand-wide one.
 *  - Writes the same JSON layout the file already uses (indentation, line endings,
 *    final newline), checks the new text parses back to exactly the old data plus
 *    the one change, copies the current file to .data/backups/ (newest 50 kept),
 *    writes a temp file next to it, fsyncs, and renames it over the original — a
 *    reader sees the old file or the new one, never half of one.
 *  - Aborts if the file changed on disk while it was working (a hand edit).
 *  - Writers are serialised by an in-process promise lock (pm2 runs one process);
 *    the lock lives on globalThis so two copies of this module share it.
 *
 * Never logs or returns file content: the Cloud file carries access tokens.
 */

export type ListMembershipResult =
  | { ok: true; changed: boolean; list: string[] }
  | {
      ok: false;
      error:
        | "invalid_input"
        | "unreadable"
        | "not_found"
        | "ambiguous"
        | "empty_list"
        | "last_member"
        | "unsafe_file"
        | "changed_on_disk"
        | "backup_failed"
        | "write_failed";
      message: string;
    };

const USERNAME_RE = /^[a-z0-9_.@-]{1,64}$/;
const KEY_RE = /^[a-z0-9_.-]{1,64}$/;
const KEEP_BACKUPS = 50;

const LOCKS = Symbol.for("megamatrix.dataListWriter.locks");

/**
 * The in-process lock every writer of a .data line file takes, keyed by the file path
 * string. Exported so the older read-modify-write helpers of the same file (the Cloud
 * numbers admin: upsert, delete, active toggle) queue behind a list edit instead of
 * landing between its re-read and its rename — and the other way round. Callers must
 * pass the same path string (the libs' FILE constant). Not re-entrant: never take it
 * again inside `run`.
 */
export function withFileLock<T>(file: string, run: () => Promise<T>): Promise<T> {
  const g = globalThis as unknown as Record<symbol, Map<string, Promise<void>> | undefined>;
  const locks = g[LOCKS] || (g[LOCKS] = new Map<string, Promise<void>>());
  const previous = locks.get(file) || Promise.resolve();
  const result = previous.then(run, run);
  const tail = result.then(
    () => undefined,
    () => undefined,
  );
  locks.set(file, tail);
  void tail.then(() => {
    if (locks.get(file) === tail) locks.delete(file);
  });
  return result;
}

const lower = (value: unknown) => String(value ?? "").trim().toLowerCase();

/** An integer JSON.parse could not hold exactly would be rewritten wrong — refuse the file instead. */
function hasUnsafeNumber(value: unknown): boolean {
  if (typeof value === "number") return Number.isInteger(value) && !Number.isSafeInteger(value);
  if (Array.isArray(value)) return value.some(hasUnsafeNumber);
  if (value && typeof value === "object") return Object.values(value as Record<string, unknown>).some(hasUnsafeNumber);
  return false;
}

/** The layout the file already uses, so a rewrite only moves the bytes that changed. */
function detectLayout(raw: string): { indent: string; eol: string; finalNewline: boolean } {
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  const indentMatch = raw.match(/\n([ \t]+)\S/);
  return { indent: indentMatch ? indentMatch[1] : "", eol, finalNewline: raw.endsWith(eol) };
}

function render(value: unknown, layout: { indent: string; eol: string; finalNewline: boolean }): string {
  let text = layout.indent ? JSON.stringify(value, null, layout.indent) : JSON.stringify(value);
  // Real newlines only come from the formatting; newlines inside strings are escaped.
  if (layout.eol !== "\n") text = text.replace(/\n/g, layout.eol);
  return layout.finalNewline ? text + layout.eol : text;
}

function backupStamp(): string {
  return new Date().toISOString().replace(/[-:]/g, "").replace(".", "");
}

async function backupCurrent(realFile: string, backupsDir: string, backupName: string): Promise<boolean> {
  try {
    await fs.mkdir(backupsDir, { recursive: true, mode: 0o700 });
    const stamp = backupStamp();
    let copied = false;
    for (let attempt = 0; attempt < 10 && !copied; attempt += 1) {
      const name = attempt === 0 ? `${backupName}.${stamp}.json` : `${backupName}.${stamp}-${attempt}.json`;
      try {
        await fs.copyFile(realFile, path.join(backupsDir, name), fsConstants.COPYFILE_EXCL);
        copied = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "EEXIST") throw err;
      }
    }
    if (!copied) return false;
  } catch {
    return false;
  }
  // Keep the newest KEEP_BACKUPS of this file. Best effort: a failed prune is not a failed write.
  try {
    const names = (await fs.readdir(backupsDir))
      .filter((n) => n.startsWith(`${backupName}.`) && n.endsWith(".json"))
      .sort();
    for (const old of names.slice(0, Math.max(0, names.length - KEEP_BACKUPS))) {
      await fs.unlink(path.join(backupsDir, old)).catch(() => undefined);
    }
  } catch {
    /* ignore */
  }
  return true;
}

function sameExceptList(before: unknown[], after: unknown, index: number, list: unknown[]): boolean {
  if (!Array.isArray(after) || after.length !== before.length) return false;
  for (let i = 0; i < before.length; i += 1) {
    if (i === index) continue;
    if (JSON.stringify(after[i]) !== JSON.stringify(before[i])) return false;
  }
  const oldEntry = before[index] as Record<string, unknown>;
  const newEntry = after[index] as Record<string, unknown>;
  if (!newEntry || typeof newEntry !== "object") return false;
  const oldKeys = Object.keys(oldEntry);
  const newKeys = Object.keys(newEntry);
  if (oldKeys.join("\u0000") !== newKeys.join("\u0000")) return false;
  for (const k of oldKeys) {
    if (k === "distribute_to") continue;
    if (JSON.stringify(oldEntry[k]) !== JSON.stringify(newEntry[k])) return false;
  }
  return JSON.stringify(newEntry.distribute_to) === JSON.stringify(list);
}

export type AppendEntryResult = {
  ok: boolean;
  added?: boolean;
  error?: "invalid_input" | "unreadable" | "unsafe_file" | "changed_on_disk" | "backup_failed" | "write_failed";
  message?: string;
};

/**
 * Append ONE new entry to a .data line list (evolution-lines.json), leaving every
 * existing entry byte-for-byte unchanged. This is how a line is ADDED without any
 * risk to the lines already configured: it refuses to touch an existing entry, and
 * if the key is already present it changes nothing and reports `added: false`.
 *
 * Same guard rails as setListMembership — same lock, re-read inside it, layout kept,
 * backup first, atomic temp+rename, aborts if the file changed on disk. The new
 * entry must carry a `key` that is not already in the file.
 */
export function appendListEntry(opts: {
  file: string;
  backupName: string;
  entry: Record<string, unknown>;
}): Promise<AppendEntryResult> {
  const entry = opts.entry;
  const key = lower((entry as { key?: unknown })?.key);
  if (!entry || typeof entry !== "object" || Array.isArray(entry) || !KEY_RE.test(key)) {
    return Promise.resolve({ ok: false, error: "invalid_input", message: "invalid entry or line key" });
  }
  return withFileLock(opts.file, async (): Promise<AppendEntryResult> => {
    let realFile: string;
    let raw: string;
    let before: Stats;
    try {
      realFile = await fs.realpath(opts.file);
      before = await fs.stat(realFile);
      raw = await fs.readFile(realFile, "utf8");
    } catch {
      return { ok: false, error: "unreadable", message: `${opts.backupName}: file missing or unreadable` };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, error: "unreadable", message: `${opts.backupName}: file is not valid JSON` };
    }
    if (!Array.isArray(parsed)) {
      return { ok: false, error: "unreadable", message: `${opts.backupName}: file is not a list` };
    }
    if (hasUnsafeNumber(parsed) || hasUnsafeNumber(entry)) {
      return { ok: false, error: "unsafe_file", message: `${opts.backupName}: holds a number too large to rewrite safely` };
    }

    // Already there — change nothing (idempotent re-provision).
    if (parsed.some((e) => e && typeof e === "object" && !Array.isArray(e) && lower((e as { key?: unknown }).key) === key)) {
      return { ok: true, added: false };
    }

    const updated = [...parsed, entry];
    const layout = detectLayout(raw);
    const text = render(updated, layout);

    let reparsed: unknown;
    try {
      reparsed = JSON.parse(text);
    } catch {
      return { ok: false, error: "write_failed", message: `${opts.backupName}: rewritten text did not parse` };
    }
    // The rewrite must be exactly the old list plus the one new entry at the end.
    if (
      !Array.isArray(reparsed) ||
      reparsed.length !== parsed.length + 1 ||
      JSON.stringify((reparsed as unknown[]).slice(0, parsed.length)) !== JSON.stringify(parsed) ||
      JSON.stringify((reparsed as unknown[])[parsed.length]) !== JSON.stringify(entry)
    ) {
      return { ok: false, error: "write_failed", message: `${opts.backupName}: rewrite would change more than the appended entry` };
    }

    const backupsDir = path.join(path.dirname(opts.file), "backups");
    if (!(await backupCurrent(realFile, backupsDir, opts.backupName))) {
      return { ok: false, error: "backup_failed", message: `${opts.backupName}: could not write the backup copy, nothing changed` };
    }

    const tmp = `${realFile}.tmp-${process.pid}-${Date.now()}`;
    try {
      const handle = await fs.open(tmp, "wx", before.mode & 0o777);
      try {
        await handle.writeFile(text, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        if (typeof process.getuid === "function" && process.getuid() === 0) await fs.chown(tmp, before.uid, before.gid);
      } catch {
        /* best effort */
      }
      const now = await fs.stat(realFile);
      if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) {
        await fs.unlink(tmp).catch(() => undefined);
        return { ok: false, error: "changed_on_disk", message: `${opts.backupName} changed while it was being edited — try again` };
      }
      await fs.rename(tmp, realFile);
    } catch {
      await fs.unlink(tmp).catch(() => undefined);
      return { ok: false, error: "write_failed", message: `${opts.backupName}: write failed, the file is unchanged` };
    }
    return { ok: true, added: true };
  });
}

export function setListMembership(opts: {
  file: string;
  backupName: string;
  key: string;
  username: string;
  on: boolean;
}): Promise<ListMembershipResult> {
  const key = lower(opts.key);
  const username = lower(opts.username);
  if (!KEY_RE.test(key) || !USERNAME_RE.test(username) || typeof opts.on !== "boolean") {
    return Promise.resolve({ ok: false, error: "invalid_input", message: "invalid line key or username" });
  }
  return withFileLock(opts.file, async (): Promise<ListMembershipResult> => {
    let realFile: string;
    let raw: string;
    let before: Stats;
    try {
      realFile = await fs.realpath(opts.file);
      before = await fs.stat(realFile);
      raw = await fs.readFile(realFile, "utf8");
    } catch {
      return { ok: false, error: "unreadable", message: `${opts.backupName}: file missing or unreadable` };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, error: "unreadable", message: `${opts.backupName}: file is not valid JSON` };
    }
    if (!Array.isArray(parsed)) {
      return { ok: false, error: "unreadable", message: `${opts.backupName}: file is not a list` };
    }
    if (hasUnsafeNumber(parsed)) {
      return { ok: false, error: "unsafe_file", message: `${opts.backupName}: holds a number too large to rewrite safely` };
    }

    const matches: number[] = [];
    parsed.forEach((entry, i) => {
      if (entry && typeof entry === "object" && !Array.isArray(entry) && lower((entry as { key?: unknown }).key) === key) {
        matches.push(i);
      }
    });
    if (!matches.length) return { ok: false, error: "not_found", message: `line ${key} is not in ${opts.backupName}` };
    if (matches.length > 1) return { ok: false, error: "ambiguous", message: `line ${key} appears more than once in ${opts.backupName}` };

    const index = matches[0];
    const entry = parsed[index] as Record<string, unknown>;
    const current = entry.distribute_to;
    if (!Array.isArray(current) || current.length === 0) {
      return {
        ok: false,
        error: "empty_list",
        message: `line ${key} has no agent list (it routes to the whole brand); it is not edited here`,
      };
    }

    const has = current.some((u) => lower(u) === username);
    const normalized = (list: unknown[]) => list.map((u) => lower(u)).filter(Boolean);
    if (opts.on === has) return { ok: true, changed: false, list: normalized(current) };

    const next = opts.on ? [...current, username] : current.filter((u) => lower(u) !== username);
    if (!next.length) {
      return {
        ok: false,
        error: "last_member",
        message: `${username} is the last agent on ${key}; removing them would send the line to the whole brand`,
      };
    }

    const updated = parsed.map((e, i) => (i === index ? { ...(e as Record<string, unknown>), distribute_to: next } : e));
    const layout = detectLayout(raw);
    const text = render(updated, layout);

    let reparsed: unknown;
    try {
      reparsed = JSON.parse(text);
    } catch {
      return { ok: false, error: "write_failed", message: `${opts.backupName}: rewritten text did not parse` };
    }
    if (!sameExceptList(parsed, reparsed, index, next)) {
      return { ok: false, error: "write_failed", message: `${opts.backupName}: rewrite would change more than the one list` };
    }
    if (render(parsed, layout) !== raw) {
      // Values are unchanged either way; only whitespace outside this list moves.
      console.warn(`[data-list-writer] ${opts.backupName}: hand-formatted file normalised on write`);
    }

    const backupsDir = path.join(path.dirname(opts.file), "backups");
    if (!(await backupCurrent(realFile, backupsDir, opts.backupName))) {
      return { ok: false, error: "backup_failed", message: `${opts.backupName}: could not write the backup copy, nothing changed` };
    }

    const tmp = `${realFile}.tmp-${process.pid}-${Date.now()}`;
    try {
      const handle = await fs.open(tmp, "wx", before.mode & 0o777);
      try {
        await handle.writeFile(text, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      try {
        // Keep the owner a hand-editor expects (only possible when running as root).
        if (typeof process.getuid === "function" && process.getuid() === 0) await fs.chown(tmp, before.uid, before.gid);
      } catch {
        /* best effort */
      }
      const now = await fs.stat(realFile);
      if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) {
        await fs.unlink(tmp).catch(() => undefined);
        return { ok: false, error: "changed_on_disk", message: `${opts.backupName} changed while it was being edited — try again` };
      }
      await fs.rename(tmp, realFile);
    } catch {
      await fs.unlink(tmp).catch(() => undefined);
      return { ok: false, error: "write_failed", message: `${opts.backupName}: write failed, the file is unchanged` };
    }
    return { ok: true, changed: true, list: normalized(next) };
  });
}
