import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RecordingRow = {
  id?: string;
  callId?: string;
  caller?: string;
  callee?: string;
  extension?: string;
  startedAt?: string;
  durationSeconds?: number;
  audioUrl?: string;
  downloadUrl?: string;
};

function normalizeRecording(row: Record<string, unknown>, index: number): RecordingRow {
  const audioUrl = String(row.audioUrl || row.audio_url || row.recordingUrl || row.recording_url || "");
  const downloadUrl = String(row.downloadUrl || row.download_url || audioUrl || "");

  return {
    id: String(row.id || row.uniqueid || row.callId || row.call_id || `recording-${index}`),
    callId: String(row.callId || row.call_id || row.uniqueid || ""),
    caller: String(row.caller || row.src || row.source || ""),
    callee: String(row.callee || row.dst || row.destination || ""),
    extension: String(row.extension || row.agent_extension || ""),
    startedAt: String(row.startedAt || row.started_at || row.calldate || row.created_at || ""),
    durationSeconds: Number(row.durationSeconds || row.duration_seconds || row.duration || 0),
    audioUrl: audioUrl || undefined,
    downloadUrl: downloadUrl || undefined,
  };
}

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const agentUsername = url.searchParams.get("agent_username") || "";
    const extension = url.searchParams.get("extension") || "";
    const date = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
    const region = url.searchParams.get("region") || "egypt";

    const baseUrl = process.env.PBX_RECORDINGS_API_URL?.replace(/\/+$/, "");
    const token = process.env.PBX_RECORDINGS_API_TOKEN;

    if (!baseUrl) {
      return NextResponse.json({
        ok: true,
        configured: false,
        recordings: [],
        strategy: {
          source: "PBX recordings API is not configured yet",
          requiredEnv: ["PBX_RECORDINGS_API_URL", "PBX_RECORDINGS_API_TOKEN"],
          expectedQuery: "agent_username, extension, date, region",
          playback: "Return audioUrl for in-page listening and downloadUrl for downloads",
        },
      });
    }

    const target = new URL(baseUrl);
    target.searchParams.set("agent_username", agentUsername);
    target.searchParams.set("extension", extension);
    target.searchParams.set("date", date);
    target.searchParams.set("region", region);

    const response = await fetch(target.toString(), {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    const result = await response.json().catch(() => null);

    if (!response.ok) {
      return NextResponse.json(
        {
          ok: false,
          configured: true,
          error: result?.error || "PBX recordings API request failed",
          status: response.status,
        },
        { status: response.status || 502 },
      );
    }

    const rows = Array.isArray(result?.recordings)
      ? result.recordings
      : Array.isArray(result)
        ? result
        : [];

    return NextResponse.json({
      ok: true,
      configured: true,
      recordings: rows.map((row: Record<string, unknown>, index: number) =>
        normalizeRecording(row, index),
      ),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to load PBX recordings";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
