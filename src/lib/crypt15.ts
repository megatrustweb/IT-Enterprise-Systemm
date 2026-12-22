/**
 * Decrypt a WhatsApp `msgstore.db.crypt15` backup, given its 64-hex backup key.
 *
 * Ported faithfully from the reference implementation (ElDavoo/wa-crypt-tools,
 * `lib/key/key15.py` + `lib/db/db15.py` + `lib/db/dbfactory.py`). Pure Node
 * `crypto` + `zlib` — no native modules, no new dependencies.
 *
 * Pipeline:
 *   root32 = bytes of the 64-hex key
 *   priv   = HMAC-SHA256(key = 32×0x00, msg = root32)
 *   aesKey = HMAC-SHA256(key = priv,     msg = "backup encryption" || 0x01)   // 32 B
 *   header = [varint size][BackupPrefix protobuf]; IV = field 3 → field 1 (16 B)
 *   data   = file[H .. -32];  tag = file[-32 .. -16];  md5 = file[-16 ..]  (md5 optional)
 *   plain  = AES-256-GCM(aesKey, iv=IV).decrypt(data, tag)
 *   db     = zlib.inflate(plain)
 *
 * NOTE: the crypto itself cannot be unit-tested without a real backup + key;
 * it is exercised by a round-trip test and matched line-for-line to the
 * reference. The GCM tag verify is the real integrity check — a wrong key
 * throws `bad_key_or_format` rather than returning garbage.
 */

import { createHmac, createDecipheriv } from "node:crypto";
import { inflateSync } from "node:zlib";

const BACKUP_ENCRYPTION = Buffer.from("backup encryption", "latin1");

/** The two-step HMAC key schedule crypt15 uses (not HKDF). */
function deriveAesKey(root32: Buffer): Buffer {
  const priv = createHmac("sha256", Buffer.alloc(32)).update(root32).digest();
  return createHmac("sha256", priv)
    .update(Buffer.concat([BACKUP_ENCRYPTION, Buffer.from([0x01])]))
    .digest();
}

/** Accept a 64-hex key (with or without spaces/dashes) → 32 raw bytes. */
export function parseBackupKey(key: string): Buffer {
  const h = String(key || "").replace(/[^0-9a-fA-F]/g, "");
  if (h.length !== 64) throw new Error("bad_key_length");
  return Buffer.from(h, "hex");
}

/** Read a base-128 varint (little-endian groups). Returns [value, bytesConsumed]. */
function readVarint(buf: Buffer, off: number): [number, number] {
  let result = 0;
  let shift = 0;
  let i = 0;
  for (; i < 9; i++) {
    const byte = buf[off + i];
    result += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) return [result, i + 1];
    shift += 7;
  }
  return [result, i];
}

/**
 * Scan a protobuf message range for one field. Returns the value's byte range
 * for a length-delimited field (wire type 2), else null.
 */
function findLenField(buf: Buffer, start: number, end: number, fieldNum: number): { start: number; end: number } | null {
  let off = start;
  while (off < end) {
    const [tag, tn] = readVarint(buf, off);
    off += tn;
    const field = Math.floor(tag / 8);
    const wire = tag & 7;
    if (wire === 2) {
      const [len, ln] = readVarint(buf, off);
      off += ln;
      if (field === fieldNum) return { start: off, end: off + len };
      off += len;
    } else if (wire === 0) {
      const [, vn] = readVarint(buf, off);
      off += vn;
    } else if (wire === 5) off += 4;
    else if (wire === 1) off += 8;
    else break; // unknown wire type → stop
  }
  return null;
}

/** Parse the file header: the 16-byte IV (BackupPrefix field 3 → C15IV field 1) and where ciphertext begins. */
function parseHeader(file: Buffer): { iv: Buffer; dataStart: number } {
  const [size, n] = readVarint(file, 0);
  const headerEnd = n + size;
  if (headerEnd > file.length) throw new Error("bad_header");
  // field 3 = e2ee_key_data (C15IV)
  const c15 = findLenField(file, n, headerEnd, 3);
  if (!c15) throw new Error("not_crypt15"); // crypt14/12 use other fields
  // field 1 = encryption_iv (16 bytes)
  const ivRange = findLenField(file, c15.start, c15.end, 1);
  if (!ivRange || ivRange.end - ivRange.start !== 16) throw new Error("bad_iv");
  return { iv: file.subarray(ivRange.start, ivRange.end), dataStart: headerEnd };
}

/** One GCM attempt; returns plaintext or null on auth failure. */
function gcm(aesKey: Buffer, iv: Buffer, data: Buffer, tag: Buffer): Buffer | null {
  try {
    const d = createDecipheriv("aes-256-gcm", aesKey, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]);
  } catch {
    return null;
  }
}

export type Crypt15Error = "bad_key_length" | "bad_header" | "not_crypt15" | "bad_iv" | "bad_key_or_format" | "inflate_failed";

/**
 * Decrypt a `.crypt15` buffer to the raw `msgstore.db` bytes. Throws a
 * `Crypt15Error` message on failure (wrong key → "bad_key_or_format").
 */
export function decryptCrypt15(file: Buffer, keyHex: string): Buffer {
  const aesKey = deriveAesKey(parseBackupKey(keyHex));
  const { iv, dataStart } = parseHeader(file);

  // Single-file layout: [data][16-byte GCM tag][16-byte MD5].
  let plain = gcm(aesKey, iv, file.subarray(dataStart, file.length - 32), file.subarray(file.length - 32, file.length - 16));
  // Multifile layout fallback: [data][16-byte GCM tag], no trailing MD5.
  if (!plain) plain = gcm(aesKey, iv, file.subarray(dataStart, file.length - 16), file.subarray(file.length - 16));
  if (!plain) throw new Error("bad_key_or_format");

  // crypt15 payload is zlib-wrapped deflate; some multifile payloads aren't compressed.
  try {
    return inflateSync(plain);
  } catch {
    if (plain.toString("latin1", 0, 15) === "SQLite format 3") return plain;
    throw new Error("inflate_failed");
  }
}
