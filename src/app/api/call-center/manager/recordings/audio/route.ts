import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { getRecordingStreamByFile } from "@/lib/sanad-recordings";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { Readable } from "node:stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/call-center/manager/recordings/audio?file=<recordingfile>
 * Streams any agent recording by its CDR filename. Manager/admin only.
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const file = String(request.nextUrl.searchParams.get("file") || "");
  const nodeStream = await getRecordingStreamByFile(file);
  if (!nodeStream) return NextResponse.json({ ok: false, error: "not found" }, { status: 404 });

  const webStream = Readable.toWeb(nodeStream as Readable) as WebReadableStream<Uint8Array>;
  return new NextResponse(webStream as unknown as ReadableStream, {
    headers: {
      "Content-Type": "audio/wav",
      "Content-Disposition": `inline; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
