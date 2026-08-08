import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Admin or the support manager only. */
function canManageSupport(req: NextRequest): boolean {
  const s = readSession(req);
  if (!s) return false;
  const r = String(s.r || "").toLowerCase();
  const ar = String(s.ar || "").toLowerCase();
  const t = String(s.t || "").toLowerCase();
  if (r === "admin") return true;
  return t === "birdie_support" && (r === "manager" || ar === "manager" || ar === "supervisor");
}

type UpstreamRec = {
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

/** Pull the recordings for one extension on one day from the PBX bridge. */
async function fetchExtRecordings(base: string, token: string, ext: string, date: string): Promise<UpstreamRec[]> {
  const url = `${base}?extension=${encodeURIComponent(ext)}&date=${encodeURIComponent(date)}&region=ksa`;
  try {
    const res = await fetch(url, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => null)) as { recordings?: UpstreamRec[]; data?: UpstreamRec[] } | null;
    return (json?.recordings || json?.data || []) as UpstreamRec[];
  } catch {
    return [];
  }
}

/**
 * GET /api/support/recordings?date=YYYY-MM-DD&number=xxxx
 * A manager overview of the whole support team's call recordings: it fans out
 * to the PBX recordings bridge for every support agent's extension, tags each
 * recording with the agent, and lets the manager search by number. Playback +
 * download use the audioUrl the bridge returns (token-signed, seekable).
 */
export async function GET(req: NextRequest) {
  if (!canManageSupport(req)) return NextResponse.json({ ok: false, error: "not allowed" }, { status: 403 });

  const base = process.env.PBX_RECORDINGS_API_URL;
  const token = process.env.PBX_RECORDINGS_API_TOKEN || "";
  if (!base) return NextResponse.json({ ok: true, configured: false, recordings: [] });

  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const date = (req.nextUrl.searchParams.get("date") || "").trim() || new Date().toISOString().slice(0, 10);
  const number = (req.nextUrl.searchParams.get("number") || "").replace(/\D/g, "");

  // Support agents and their extensions.
  const { data: agentRows } = await supabase
    .from("call_center_agents")
    .select("username, display_name, sip_extension")
    .eq("team", "birdie_support");
  const extMap = new Map<string, { username: string; name: string }>();
  for (const a of agentRows || []) {
    const ext = String((a as { sip_extension?: string }).sip_extension || "").replace(/\D/g, "");
    if (!ext) continue;
    extMap.set(ext, {
      username: (a as { username: string }).username,
      name: (a as { display_name?: string }).display_name || (a as { username: string }).username,
    });
  }
  if (extMap.size === 0) return NextResponse.json({ ok: true, configured: true, date, recordings: [] });

  const perExt = await Promise.all(
    Array.from(extMap.keys()).map(async (ext) => {
      const rows = await fetchExtRecordings(base, token, ext, date);
      const who = extMap.get(ext)!;
      return rows.map((r) => {
        const caller = String(r.caller || "");
        const callee = String(r.callee || "");
        const outbound = caller === ext;
        const other = outbound ? callee : caller;
        return {
          id: r.id || r.callId || `${ext}-${r.startedAt}`,
          agent_username: who.username,
          agent_name: who.name,
          extension: ext,
          direction: outbound ? "outbound" : "inbound",
          number: other,
          startedAt: r.startedAt || null,
          durationSeconds: Number(r.durationSeconds || 0),
          audioUrl: r.audioUrl || null,
          downloadUrl: r.downloadUrl || null,
        };
      });
    }),
  );

  let recordings = perExt.flat();
  if (number) recordings = recordings.filter((r) => String(r.number || "").replace(/\D/g, "").includes(number));
  recordings.sort((a, b) => String(b.startedAt || "").localeCompare(String(a.startedAt || "")));

  return NextResponse.json({ ok: true, configured: true, date, count: recordings.length, recordings });
}
