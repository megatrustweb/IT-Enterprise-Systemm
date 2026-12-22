import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { readSession, canManageModerationLines } from "@/lib/session";
import { evolutionLine } from "@/lib/whatsapp-evolution-lines";
import { decryptCrypt15 } from "@/lib/crypt15";
import { extractMessages } from "@/lib/msgstore-reader";
import { ingestCrypt15Rows } from "@/lib/moderation-backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/moderation-lines/backup-file
 *
 * In-app `.crypt15` import (the second backup method, done server-side with the
 * key). The raw encrypted file is uploaded in chunks to beat the request-body
 * cap, then decrypted + parsed + loaded onto the line in one finalize call.
 * Reem / Dr. Nessren only.
 *
 * Body is one of:
 *   { line, action:"init" }                       -> { ok, uploadId }
 *   { action:"chunk",  uploadId, dataB64 }         -> { ok, received }
 *   { line, action:"finalize", uploadId, key }     -> { ok, stored, conversations, total }
 *
 * The backup key is used in memory only on finalize — never written to disk or logged.
 */

const TMP_DIR = path.join(process.cwd(), ".data", "mod-backup-tmp");
const MAX_FILE_BYTES = 200 * 1024 * 1024; // 200 MB cap on an assembled .crypt15
const ID_RE = /^[a-f0-9]{24}$/;

function tmpPath(uploadId: string): string | null {
  if (!ID_RE.test(uploadId)) return null; // no path traversal
  return path.join(TMP_DIR, `${uploadId}.crypt15`);
}

async function fileSize(p: string): Promise<number> {
  try {
    return (await fs.stat(p)).size;
  } catch {
    return 0;
  }
}

export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canManageModerationLines(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }

  let body: { line?: string; action?: string; uploadId?: string; dataB64?: string; key?: string } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "bad_request" }, { status: 400 });
  }
  const action = String(body.action || "");

  try {
    await fs.mkdir(TMP_DIR, { recursive: true });

    if (action === "init") {
      const line = String(body.line || "").trim().toLowerCase();
      if (!evolutionLine(line)?.moderation) {
        return NextResponse.json({ ok: false, message: "الخط ده مش من خطوط المودريشن" }, { status: 400 });
      }
      const uploadId = randomBytes(12).toString("hex"); // 24 hex chars
      await fs.writeFile(tmpPath(uploadId) as string, Buffer.alloc(0));
      return NextResponse.json({ ok: true, uploadId });
    }

    if (action === "chunk") {
      const p = tmpPath(String(body.uploadId || ""));
      if (!p) return NextResponse.json({ ok: false, message: "bad_upload" }, { status: 400 });
      const exists = await fs.stat(p).then(() => true).catch(() => false);
      if (!exists) return NextResponse.json({ ok: false, message: "unknown_upload" }, { status: 400 });
      const chunk = Buffer.from(String(body.dataB64 || ""), "base64");
      if (!chunk.length) return NextResponse.json({ ok: false, message: "empty_chunk" }, { status: 400 });
      if ((await fileSize(p)) + chunk.length > MAX_FILE_BYTES) {
        await fs.rm(p, { force: true });
        return NextResponse.json({ ok: false, message: "الملف أكبر من 200 ميجا" }, { status: 400 });
      }
      await fs.appendFile(p, chunk);
      return NextResponse.json({ ok: true, received: await fileSize(p) });
    }

    if (action === "finalize") {
      const line = String(body.line || "").trim().toLowerCase();
      const p = tmpPath(String(body.uploadId || ""));
      const key = String(body.key || "");
      if (!p) return NextResponse.json({ ok: false, message: "bad_upload" }, { status: 400 });
      if (!evolutionLine(line)?.moderation) {
        await fs.rm(p, { force: true });
        return NextResponse.json({ ok: false, message: "الخط ده مش من خطوط المودريشن" }, { status: 400 });
      }
      let file: Buffer;
      try {
        file = await fs.readFile(p);
      } catch {
        return NextResponse.json({ ok: false, message: "unknown_upload" }, { status: 400 });
      }
      if (!file.length) {
        await fs.rm(p, { force: true });
        return NextResponse.json({ ok: false, message: "الملف فاضي" }, { status: 400 });
      }

      let db: Buffer;
      try {
        db = decryptCrypt15(file, key);
      } catch (e) {
        await fs.rm(p, { force: true });
        const msg = (e as Error)?.message;
        const human =
          msg === "bad_key_length" ? "المفتاح لازم يكون 64 خانة (hex)"
          : msg === "bad_key_or_format" ? "المفتاح غلط أو الملف مش crypt15"
          : msg === "not_crypt15" ? "الملف مش نوع crypt15"
          : "ما قدرناش نفك تشفير الملف";
        return NextResponse.json({ ok: false, message: human }, { status: 400 });
      }

      let rows;
      try {
        rows = extractMessages(db);
      } catch {
        await fs.rm(p, { force: true });
        return NextResponse.json({ ok: false, message: "اتفك التشفير بس شكل قاعدة البيانات مش متوقع" }, { status: 400 });
      }

      const result = await ingestCrypt15Rows(line, rows);
      await fs.rm(p, { force: true });
      if (!result.ok) {
        return NextResponse.json({ ok: false, message: result.message || result.error }, { status: 400 });
      }
      return NextResponse.json({ ok: true, stored: result.stored, conversations: result.conversations, total: rows.length });
    }

    return NextResponse.json({ ok: false, message: "unknown_action" }, { status: 400 });
  } catch {
    return NextResponse.json({ ok: false, message: "server_error" }, { status: 500 });
  }
}
