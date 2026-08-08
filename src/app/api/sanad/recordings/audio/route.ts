import { NextRequest, NextResponse } from "next/server";
import { readSession, canManageCallCenter } from "@/lib/session";
import { getAgentRecordingStream } from "@/lib/sanad-recordings";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { Readable } from "node:stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sanad/recordings/audio?dateDir=YYYY/MM/DD&file=<name>.wav[&agent=]
 * Streams one recording (validated to belong to the requesting agent).
 */
export async function GET(request: NextRequest) {
  const session = readSession(request);
  if (!session) return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });

  const q = request.nextUrl.searchParams;
  const requested = String(q.get("agent") || "").trim();
  const agentUsername = requested && canManageCallCenter(session) ? requested : session.u;
  const dateDir = String(q.get("dateDir") || "");
  const file = String(q.get("file") || "");

  const nodeStream = await getAgentRecordingStream(agentUsername, dateDir, file);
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
