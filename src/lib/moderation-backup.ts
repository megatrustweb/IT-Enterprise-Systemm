import { createHash } from "node:crypto";
import { insertWhatsAppMessage, upsertWhatsAppConversation } from "@/lib/whatsapp-messages-db";
import { autoCatchOwner } from "@/lib/customer-owners-db";
import { evolutionLine, evolutionLineAgents } from "@/lib/whatsapp-evolution-lines";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { normalizeCallCenterBrand, type CallCenterBrand } from "@/lib/call-center-workspaces";
import type { MsgRow } from "@/lib/msgstore-reader";

/**
 * Full-backup ingestion for a moderation line (the second backup method).
 *
 * WhatsApp's own `.crypt15` backup is decrypted with its 64-digit key by the
 * existing local tool — the same one that produced the Melsya / Sayed / Asmaa
 * archives — and the decrypted messages are uploaded here, per line, in batches.
 * This is the loader: it drops those messages onto the line exactly like the live
 * history sync does (quiet, owner-pinned, idempotent), so whichever method pulled
 * a message, it lands once.
 *
 * Deliberately NOT a crypt15 decryptor: that step stays the proven local one. This
 * accepts a liberal row shape so whatever the tool exports maps cleanly.
 */

export type BackupRow = {
  phone?: string | number;
  number?: string | number;
  fromMe?: boolean;
  from_me?: boolean;
  direction?: string;
  text?: string;
  body?: string;
  message?: string;
  ts?: number | string;
  timestamp?: number | string;
  date?: number | string;
  wa_id?: string;
  id?: string;
};

export type BackupIngestResult = { ok: boolean; stored: number; conversations: number; error?: string; message?: string };

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** A stable id for a row with no WhatsApp id, so a re-upload dedups instead of doubling. */
function stableId(line: string, phone: string, outbound: boolean, iso: string, text: string): string {
  const h = createHash("sha1").update(`${line}|${phone}|${outbound ? 1 : 0}|${iso}|${text}`).digest("hex").slice(0, 28);
  return `bk_${line}_${h}`;
}

function toIso(t: unknown): string {
  if (typeof t === "number" && Number.isFinite(t) && t > 0) {
    // Seconds vs milliseconds — WhatsApp msgstore is ms, some exports are seconds.
    return new Date(t < 1e12 ? t * 1000 : t).toISOString();
  }
  if (typeof t === "string" && t.trim()) {
    const p = Date.parse(t.trim());
    if (Number.isFinite(p)) return new Date(p).toISOString();
  }
  return new Date().toISOString();
}

/** The most rows one upload may carry — keeps the request under the 10 MB body cap. */
export const BACKUP_BATCH_MAX = 2000;

/**
 * Load one batch of decrypted backup rows onto a moderation line: store each
 * message (deduped by its WhatsApp id, or a stable synthetic one), quietly ensure
 * the conversation on the line, and pin the thread to the line's moderator.
 */
export async function ingestModerationBackup(line: string, rows: BackupRow[]): Promise<BackupIngestResult> {
  const key = lower(line);
  const cfg = evolutionLine(key);
  if (!cfg?.moderation) return { ok: false, stored: 0, conversations: 0, error: "bad_line", message: "الخط ده مش من خطوط المودريشن" };
  if (!Array.isArray(rows) || !rows.length) return { ok: true, stored: 0, conversations: 0 };
  if (rows.length > BACKUP_BATCH_MAX) {
    return { ok: false, stored: 0, conversations: 0, error: "too_many", message: `الدفعة الواحدة آخرها ${BACKUP_BATCH_MAX} رسالة` };
  }

  const brand = (cfg.brand || normalizeCallCenterBrand(key)) as string;
  const owner = (evolutionLineAgents(key) || [])[0] || null;
  const latest = new Map<string, { body: string; at: string; outbound: boolean }>();
  let stored = 0;

  for (const r of rows) {
    const rawPhone = String(r.phone ?? r.number ?? "").trim();
    const phone = normalizeWhatsAppPhone(rawPhone) || rawPhone.replace(/\D/g, "");
    if (!phone || phone.length < 8 || phone.length > 15) continue;
    const text = String(r.text ?? r.body ?? r.message ?? "").trim() || "(no text)";
    const dir = lower(r.direction);
    const outbound = r.fromMe === true || r.from_me === true || dir === "outbound" || dir === "out" || dir === "sent";
    const iso = toIso(r.ts ?? r.timestamp ?? r.date);
    const waId = r.wa_id || r.id ? String(r.wa_id || r.id).slice(0, 128) : stableId(key, phone, outbound, iso, text);

    const result = await insertWhatsAppMessage({
      customer_phone: phone,
      body: text,
      direction: outbound ? "outbound" : "inbound",
      status: outbound ? "sent" : "received",
      wa_message_id: waId,
      created_at: iso,
      brand: brand as unknown as CallCenterBrand,
      raw_payload: { source: "evolution", instance: key, history: true, backup: true },
    }).catch(() => null);
    if (!result || (result as { duplicate?: boolean })?.duplicate) continue;
    stored++;

    const prev = latest.get(phone);
    if (!prev || prev.at < iso) latest.set(phone, { body: text, at: iso, outbound });
  }

  for (const [phone, tail] of latest) {
    await upsertWhatsAppConversation({
      customer_phone: phone,
      last_message: tail.body,
      last_message_at: tail.at,
      incrementUnread: false,
      keepUnread: true,
      isGroup: false,
      direction: tail.outbound ? "outbound" : "inbound",
      instance: key,
    }).catch(() => null);
    if (owner) await autoCatchOwner(phone, owner, null, key).catch(() => null);
  }
  return { ok: true, stored, conversations: latest.size };
}

/**
 * Ingest messages pulled straight out of a decrypted `.crypt15` (the in-app
 * decryptor path), batched through the same quiet/idempotent loader above so a
 * message lands once no matter which method brought it in.
 */
export async function ingestCrypt15Rows(line: string, rows: MsgRow[]): Promise<BackupIngestResult> {
  const cfg = evolutionLine(lower(line));
  if (!cfg?.moderation) return { ok: false, stored: 0, conversations: 0, error: "bad_line", message: "الخط ده مش من خطوط المودريشن" };
  let stored = 0;
  const phones = new Set<string>();
  for (let i = 0; i < rows.length; i += BACKUP_BATCH_MAX) {
    const batch = rows.slice(i, i + BACKUP_BATCH_MAX).map((m) => ({
      phone: m.phone,
      text: m.text,
      fromMe: m.fromMe,
      ts: m.ts,
      wa_id: m.waId,
    }));
    const r = await ingestModerationBackup(line, batch);
    if (!r.ok) return r;
    stored += r.stored;
    for (const b of batch) phones.add(b.phone);
  }
  return { ok: true, stored, conversations: phones.size };
}
