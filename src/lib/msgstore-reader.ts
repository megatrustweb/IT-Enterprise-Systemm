/**
 * Minimal, dependency-free SQLite reader — just enough to table-scan a WhatsApp
 * `msgstore.db` and pull its text messages out.
 *
 * Why hand-rolled: the production app installs no native modules and pins no
 * sqlite dependency, so `better-sqlite3` (needs compiling) and `node:sqlite`
 * (needs a recent Node + a flag) are both deploy risks. The SQLite file format
 * is stable and public, and we only ever read — table B-tree scans, no indexes,
 * no writes — so a small pure reader is the safe, portable choice.
 *
 * It implements exactly what a msgstore scan needs: the file header, the
 * `sqlite_master` schema, table-leaf and table-interior B-tree pages, overflow
 * pages, and the record (serial-type) format. It is NOT a general SQL engine.
 */

/* ------------------------------------------------------------------ */
/* Low-level SQLite file reader                                        */
/* ------------------------------------------------------------------ */

type Cell = { rowid: number; values: Array<number | string | Uint8Array | null> };

export class SqliteFile {
  private buf: Buffer;
  private pageSize: number;
  private usableSize: number;

  constructor(buf: Buffer) {
    if (buf.length < 100 || buf.toString("latin1", 0, 16) !== "SQLite format 3\u0000") {
      throw new Error("not_sqlite");
    }
    this.buf = buf;
    let ps = buf.readUInt16BE(16);
    if (ps === 1) ps = 65536; // the one special-cased value
    this.pageSize = ps;
    const reserved = buf.readUInt8(20);
    this.usableSize = ps - reserved;
  }

  /** 1-based page fetch. */
  private page(n: number): Buffer {
    const start = (n - 1) * this.pageSize;
    return this.buf.subarray(start, start + this.pageSize);
  }

  /** Read a big-endian varint; returns [value, bytesConsumed]. Caps at 53-bit safe int. */
  private static varint(b: Buffer, off: number): [number, number] {
    let result = 0;
    let i = 0;
    for (; i < 8; i++) {
      const byte = b[off + i];
      result = result * 128 + (byte & 0x7f);
      if ((byte & 0x80) === 0) return [result, i + 1];
    }
    // 9th byte uses all 8 bits
    result = result * 256 + b[off + 8];
    return [result, 9];
  }

  /** Walk a table B-tree from its root page, invoking cb for every leaf cell. */
  private walkTable(rootPage: number, cb: (cell: Cell) => void): void {
    const seen = new Set<number>();
    const stack = [rootPage];
    while (stack.length) {
      const pageNo = stack.pop() as number;
      if (seen.has(pageNo)) continue; // guard against cyclic corruption
      seen.add(pageNo);
      const page = this.page(pageNo);
      // Page 1 carries the 100-byte DB header before its B-tree header.
      const hdr = pageNo === 1 ? 100 : 0;
      const type = page[hdr];
      const cellCount = page.readUInt16BE(hdr + 3);
      if (type === 0x05) {
        // interior table page: cell = [4-byte left child][varint rowid]
        const cellPtrBase = hdr + 12;
        for (let c = 0; c < cellCount; c++) {
          const ptr = page.readUInt16BE(cellPtrBase + c * 2);
          stack.push(page.readUInt32BE(ptr));
        }
        stack.push(page.readUInt32BE(hdr + 8)); // right-most pointer
      } else if (type === 0x0d) {
        // leaf table page
        const cellPtrBase = hdr + 8;
        for (let c = 0; c < cellCount; c++) {
          const ptr = page.readUInt16BE(cellPtrBase + c * 2);
          this.readLeafCell(page, ptr, cb);
        }
      }
      // other page types (index b-trees) are irrelevant to a table scan
    }
  }

  private readLeafCell(page: Buffer, ptr: number, cb: (cell: Cell) => void): void {
    let off = ptr;
    const [payloadLen, n1] = SqliteFile.varint(page, off);
    off += n1;
    const [rowid, n2] = SqliteFile.varint(page, off);
    off += n2;

    // Spilled payload: part lives on overflow pages (chained by a 4-byte next-page ptr).
    const usable = this.usableSize;
    const maxLocal = usable - 35;
    let payload: Buffer;
    if (payloadLen <= maxLocal) {
      payload = page.subarray(off, off + payloadLen);
    } else {
      const minLocal = (usable - 12) * 32 / 255 - 23;
      let local = minLocal + ((payloadLen - minLocal) % (usable - 4));
      if (local > maxLocal) local = minLocal;
      local = Math.floor(local);
      const parts: Buffer[] = [page.subarray(off, off + local)];
      let next = page.readUInt32BE(off + local);
      let remaining = payloadLen - local;
      const guard = new Set<number>();
      while (next !== 0 && remaining > 0 && !guard.has(next)) {
        guard.add(next);
        const op = this.page(next);
        next = op.readUInt32BE(0);
        const take = Math.min(remaining, usable - 4);
        parts.push(op.subarray(4, 4 + take));
        remaining -= take;
      }
      payload = Buffer.concat(parts);
    }
    cb({ rowid, values: SqliteFile.decodeRecord(payload) });
  }

  /** Decode a record (header of serial types, then the body values). */
  private static decodeRecord(payload: Buffer): Array<number | string | Uint8Array | null> {
    const [headerLen, hn] = SqliteFile.varint(payload, 0);
    const serials: number[] = [];
    let p = hn;
    while (p < headerLen) {
      const [s, n] = SqliteFile.varint(payload, p);
      serials.push(s);
      p += n;
    }
    const out: Array<number | string | Uint8Array | null> = [];
    let body = headerLen;
    for (const s of serials) {
      if (s === 0) out.push(null);
      else if (s === 1) { out.push(payload.readInt8(body)); body += 1; }
      else if (s === 2) { out.push(payload.readInt16BE(body)); body += 2; }
      else if (s === 3) { out.push(SqliteFile.readIntBE(payload, body, 3)); body += 3; }
      else if (s === 4) { out.push(payload.readInt32BE(body)); body += 4; }
      else if (s === 5) { out.push(SqliteFile.readIntBE(payload, body, 6)); body += 6; }
      else if (s === 6) { out.push(SqliteFile.readIntBE(payload, body, 8)); body += 8; }
      else if (s === 7) { out.push(payload.readDoubleBE(body)); body += 8; }
      else if (s === 8) out.push(0);
      else if (s === 9) out.push(1);
      else if (s >= 12 && s % 2 === 0) { const len = (s - 12) / 2; out.push(payload.subarray(body, body + len)); body += len; }
      else if (s >= 13) { const len = (s - 13) / 2; out.push(payload.toString("utf8", body, body + len)); body += len; }
      else out.push(null); // reserved 10/11
    }
    return out;
  }

  /** Signed big-endian integer of `bytes` length (3, 6 or 8 bytes), 53-bit safe. */
  private static readIntBE(b: Buffer, off: number, bytes: number): number {
    let v = 0;
    for (let i = 0; i < bytes; i++) v = v * 256 + b[off + i];
    const max = Math.pow(2, bytes * 8 - 1);
    if (v >= max) v -= max * 2; // two's complement
    return v;
  }

  /** Read the schema: every table's name → { rootPage, columns[] }. */
  schema(): Map<string, { rootPage: number; columns: string[] }> {
    const out = new Map<string, { rootPage: number; columns: string[] }>();
    this.walkTable(1, ({ values }) => {
      // sqlite_master: type, name, tbl_name, rootpage, sql
      const type = values[0];
      const name = values[1];
      const rootpage = values[3];
      const sql = values[4];
      if (type === "table" && typeof name === "string" && typeof rootpage === "number") {
        out.set(name, { rootPage: rootpage, columns: parseColumns(typeof sql === "string" ? sql : "") });
      }
    });
    return out;
  }

  /** Read every row of a table as an object keyed by column name (plus `_rowid`). */
  readTable(name: string, schema?: Map<string, { rootPage: number; columns: string[] }>): Array<Record<string, number | string | Uint8Array | null>> {
    const sch = schema || this.schema();
    const info = sch.get(name);
    if (!info) return [];
    const rows: Array<Record<string, number | string | Uint8Array | null>> = [];
    this.walkTable(info.rootPage, ({ rowid, values }) => {
      const row: Record<string, number | string | Uint8Array | null> = { _rowid: rowid };
      for (let i = 0; i < info.columns.length; i++) {
        let v = values[i];
        // INTEGER PRIMARY KEY columns are stored as NULL and aliased to the rowid.
        if ((v === null || v === undefined) && i === 0) v = rowid;
        row[info.columns[i]] = v === undefined ? null : v;
      }
      rows.push(row);
    });
    return rows;
  }
}

/** Pull column names, in declaration order, out of a CREATE TABLE statement. */
function parseColumns(sql: string): string[] {
  const open = sql.indexOf("(");
  const close = sql.lastIndexOf(")");
  if (open < 0 || close < 0 || close < open) return [];
  const inner = sql.slice(open + 1, close);
  // split on top-level commas (ignore commas inside parentheses)
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of inner) {
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; }
    else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  const cols: string[] = [];
  const reserved = /^(primary|unique|check|foreign|constraint|key)\b/i;
  for (const raw of parts) {
    const def = raw.trim();
    if (!def || reserved.test(def)) continue;
    const m = def.match(/^("([^"]+)"|`([^`]+)`|\[([^\]]+)\]|(\w+))/);
    if (m) cols.push(m[2] || m[3] || m[4] || m[5]);
  }
  return cols;
}

/* ------------------------------------------------------------------ */
/* msgstore → rows                                                     */
/* ------------------------------------------------------------------ */

export type MsgRow = { phone: string; text: string; fromMe: boolean; ts: number; waId?: string };

const digits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** True for a 1-1 chat jid, false for groups / broadcast / status. */
function individualPhone(user: unknown, server: unknown, rawString: unknown): string | null {
  const raw = String(rawString ?? "");
  if (raw.includes("@g.us") || raw.includes("broadcast") || raw.includes("status@")) return null;
  const srv = String(server ?? "");
  if (srv && srv !== "s.whatsapp.net" && srv !== "c.us") return null;
  const d = digits(user ?? (raw.includes("@") ? raw.split("@")[0] : raw));
  if (d.length < 8 || d.length > 15) return null;
  return d;
}

/**
 * Extract text messages from a decrypted msgstore.db. Handles both the modern
 * schema (message + chat + jid) and the legacy one (messages with inline jid).
 */
export function extractMessages(dbBytes: Buffer): MsgRow[] {
  const db = new SqliteFile(dbBytes);
  const schema = db.schema();
  const out: MsgRow[] = [];
  const done = () => out.sort((a, b) => a.ts - b.ts); // B-tree scan order isn't chronological; make it deterministic

  if (schema.has("message") && schema.has("chat") && schema.has("jid")) {
    // modern schema
    const jids = new Map<number, string | null>(); // jid._id -> phone|null
    for (const j of db.readTable("jid", schema)) {
      jids.set(Number(j._id), individualPhone(j.user, j.server, j.raw_string));
    }
    const chatToJid = new Map<number, number>(); // chat._id -> jid_row_id
    for (const c of db.readTable("chat", schema)) {
      chatToJid.set(Number(c._id), Number(c.jid_row_id));
    }
    for (const m of db.readTable("message", schema)) {
      const text = typeof m.text_data === "string" ? m.text_data : "";
      if (!text) continue; // text messages only
      const chatId = Number(m.chat_row_id);
      const jidId = chatToJid.get(chatId);
      const phone = jidId != null ? jids.get(jidId) : null;
      if (!phone) continue;
      out.push({
        phone,
        text,
        fromMe: Number(m.from_me) === 1,
        ts: Number(m.timestamp) || 0,
        waId: typeof m.key_id === "string" ? m.key_id : undefined,
      });
    }
    return done();
  }

  if (schema.has("messages")) {
    // legacy schema
    for (const m of db.readTable("messages", schema)) {
      const text = typeof m.data === "string" ? m.data : "";
      if (!text) continue;
      const phone = individualPhone(null, null, m.key_remote_jid);
      if (!phone) continue;
      out.push({
        phone,
        text,
        fromMe: Number(m.key_from_me) === 1,
        ts: Number(m.timestamp) || 0,
        waId: typeof m.key_id === "string" ? m.key_id : undefined,
      });
    }
    return done();
  }

  throw new Error("unknown_msgstore_schema");
}
