/**
 * Local store for WhatsApp media.
 *
 * WhatsApp serves media from its CDN for a limited window (~2 weeks on this
 * account) and then drops it for good; Evolution keeps only the encrypted URL.
 * So anything we want the agent to still see next month has to be pulled down
 * once and kept. Files live OUTSIDE the repo, because the deploy workflow runs
 * `git reset --hard` and the archive must survive it.
 */

import { promises as fs } from "fs";
import path from "path";

/** Where downloaded media lives. Override with WHATSAPP_MEDIA_DIR. */
export function mediaRoot(): string {
  return process.env.WHATSAPP_MEDIA_DIR || "/var/www/whatsapp-media";
}

/**
 * WhatsApp message ids: Evolution ids are alphanumeric; Meta Cloud ids look like
 * "wamid.HBgM…" — they carry a dot and can end in "=" padding, and run longer. We
 * allow those characters but never "/" or "\" (so nothing can point at another
 * directory), and reject any ".." for good measure. findStoredMedia also re-checks
 * the resolved path stays inside the store.
 */
const SAFE_ID = /^[A-Za-z0-9_.=-]{5,128}$/;
const SAFE_INSTANCE = /^[a-z0-9_]{1,40}$/;

export function isSafeMediaId(id: string): boolean {
  return SAFE_ID.test(id) && !id.includes("..");
}

export type StoredMedia = {
  filePath: string;
  mimetype: string;
  size: number;
  filename: string;
};

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  mp4: "video/mp4", "3gp": "video/3gpp", mov: "video/quicktime", webm: "video/webm",
  ogg: "audio/ogg", mp3: "audio/mpeg", m4a: "audio/mp4", amr: "audio/amr", opus: "audio/ogg",
  pdf: "application/pdf", zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
};

export function mimeForExtension(ext: string): string {
  return MIME_BY_EXT[ext.toLowerCase()] || "application/octet-stream";
}

/** Find a stored file for this message id, whatever extension it was saved with. */
export async function findStoredMedia(
  instance: string,
  waMessageId: string,
): Promise<StoredMedia | null> {
  if (!isSafeMediaId(waMessageId) || !SAFE_INSTANCE.test(instance)) return null;

  const dir = path.join(mediaRoot(), instance);
  let entries: string[];
  try {
    entries = await fs.readdir(dir);
  } catch {
    return null;
  }

  const match = entries.find((f) => f.startsWith(`${waMessageId}.`));
  if (!match) return null;

  const filePath = path.join(dir, match);
  // Belt and braces: never serve anything that resolved outside the store.
  if (!filePath.startsWith(path.join(mediaRoot(), instance) + path.sep)) return null;

  const stat = await fs.stat(filePath).catch(() => null);
  if (!stat || !stat.isFile()) return null;

  const ext = match.split(".").pop() || "";
  return { filePath, mimetype: mimeForExtension(ext), size: stat.size, filename: match };
}

/** Persist a freshly downloaded file and return where it landed. */
export async function storeMedia(
  instance: string,
  waMessageId: string,
  ext: string,
  data: Buffer,
): Promise<string | null> {
  if (!isSafeMediaId(waMessageId) || !SAFE_INSTANCE.test(instance)) return null;
  const safeExt = (ext || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  const dir = path.join(mediaRoot(), instance);
  await fs.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, `${waMessageId}.${safeExt}`);
  await fs.writeFile(filePath, data);
  return filePath;
}

export function extensionForMime(mimetype: string): string {
  const base = mimetype.split(";")[0].trim().toLowerCase();
  for (const [ext, mime] of Object.entries(MIME_BY_EXT)) {
    if (mime === base) return ext;
  }
  return "bin";
}
