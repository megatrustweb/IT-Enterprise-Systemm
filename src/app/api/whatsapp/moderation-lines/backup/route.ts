import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageModerationLines } from "@/lib/session";
import { ingestModerationBackup, type BackupRow } from "@/lib/moderation-backup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/moderation-lines/backup
 * Load one batch of a line's decrypted .crypt15 backup (the second method). Body:
 *   { line: "<key>", messages: BackupRow[] }
 * The .crypt15 is decrypted with its key by the existing local tool; this only
 * loads the decrypted messages onto the line (idempotent). Reem / Dr. Nessren only.
 */
export async function POST(request: NextRequest) {
  const session = readSession(request);
  if (!canManageModerationLines(session)) {
    return NextResponse.json({ ok: false, message: "forbidden" }, { status: 403 });
  }
  let body: { line?: string; messages?: BackupRow[] } = {};
  try {
    body = (await request.json()) as { line?: string; messages?: BackupRow[] };
  } catch {
    return NextResponse.json({ ok: false, message: "bad_request" }, { status: 400 });
  }
  const line = String(body.line || "");
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const result = await ingestModerationBackup(line, messages);
  if (!result.ok) {
    return NextResponse.json({ ok: false, message: result.message || result.error }, { status: 400 });
  }
  return NextResponse.json(result);
}
