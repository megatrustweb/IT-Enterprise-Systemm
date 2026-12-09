import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { EGYPT_CALLS_TABLE } from "@/lib/call-center-db";

const execFileP = promisify(execFile);

/**
 * Agent call recordings live on the office FreePBX under
 * /var/spool/asterisk/monitor/YYYY/MM/DD/ with names like
 *   out-<dialled>-<src>-<YYYYMMDD>-<HHMMSS>-<uniqueid>.<chan>.wav
 * The cloud server reaches the PBX only through the persistent reverse SSH
 * tunnel (127.0.0.1:12222), the same path used by pbx-provision. Since all
 * outbound calls share one channel id in the filename (not the agent's ext), we
 * map a recording to an agent by matching the DIALLED number against that
 * agent's own logged calls for the day.
 */

const PBX_SSH_HOST = process.env.PBX_SSH_HOST || "127.0.0.1";
const PBX_SSH_PORT = process.env.PBX_SSH_PORT || "12222";
const PBX_SSH_USER = process.env.PBX_SSH_USER || "root";
const PBX_SSH_KEY = process.env.PBX_SSH_KEY || "/root/.ssh/pbx_prov_key";
const MONITOR_ROOT = process.env.PBX_MONITOR_ROOT || "/var/spool/asterisk/monitor";

/** Basename of a FreePBX recording: no slashes, no traversal — safe to interpolate. */
const REC_NAME_RE = /^[A-Za-z]+-[\d+]*-[\w+]*-\d{8}-\d{6}-[\w.]+\.wav$/;
/** A date dir we accept: YYYY/MM/DD only. */
const DATE_DIR_RE = /^\d{4}\/\d{2}\/\d{2}$/;

function sshBase(): string[] {
  return [
    "-p", PBX_SSH_PORT, "-i", PBX_SSH_KEY,
    "-o", "StrictHostKeyChecking=accept-new", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15",
    `${PBX_SSH_USER}@${PBX_SSH_HOST}`,
  ];
}

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function digits(s: string | null | undefined): string {
  return String(s || "").replace(/\D/g, "");
}

/** Candidate dialled-string forms for one logged call (with/without the "8" prefix). */
function callNumberForms(routed: string | null, phone: string | null): string[] {
  const r = digits(routed);
  const p = digits(phone);
  const forms = new Set<string>();
  for (const v of [r, p, p && `8${p}`]) if (v) forms.add(v);
  return [...forms];
}

/** Does a recording's dialled number belong to one of the agent's calls? */
function matchesAgent(dialled: string, agentForms: Set<string>, agentTails: string[]): boolean {
  if (agentForms.has(dialled)) return true;
  // last 9 digits (the significant part of an Egyptian mobile) as a fallback
  const tail = dialled.slice(-9);
  return tail.length >= 8 && agentTails.includes(tail);
}

export type AgentRecording = {
  file: string;
  dateDir: string; // YYYY/MM/DD
  number: string;
  time: string; // HH:MM:SS
  direction: string;
  sizeKB: number;
};

/** Recordings on the PBX for `date` (YYYY-MM-DD) that belong to this agent. */
export async function listAgentRecordings(agentUsername: string, date: string): Promise<AgentRecording[]> {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return [];
  const dateDir = `${m[1]}/${m[2]}/${m[3]}`;
  if (!DATE_DIR_RE.test(dateDir)) return [];

  const supabase = admin();
  if (!supabase) return [];

  // The agent's calls that day → the numbers we accept.
  const dayStart = new Date(`${date}T00:00:00.000Z`).toISOString();
  const dayEnd = new Date(`${date}T23:59:59.999Z`).toISOString();
  const { data: logs } = await supabase
    .from(EGYPT_CALLS_TABLE)
    .select("routed_number, phone_number")
    .eq("agent_username", agentUsername)
    .gte("started_at", dayStart)
    .lte("started_at", dayEnd)
    .limit(5000);
  const forms = new Set<string>();
  const tails: string[] = [];
  for (const row of (logs || []) as Array<{ routed_number: string; phone_number: string }>) {
    for (const f of callNumberForms(row.routed_number, row.phone_number)) {
      forms.add(f);
      const t = f.slice(-9);
      if (t.length >= 8) tails.push(t);
    }
  }
  if (!forms.size) return [];

  // List the day's recordings from the PBX (filename<TAB>bytes).
  let out = "";
  try {
    const res = await execFileP("ssh", [...sshBase(), `find ${MONITOR_ROOT}/${dateDir} -maxdepth 1 -type f -name '*.wav' -printf '%f\\t%s\\n' 2>/dev/null`], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
    out = res.stdout || "";
  } catch {
    return [];
  }

  const recs: AgentRecording[] = [];
  for (const line of out.split("\n")) {
    const [file, sizeStr] = line.split("\t");
    if (!file || !REC_NAME_RE.test(file)) continue;
    // Skip empty recordings (unanswered calls leave a ~44-byte WAV header only).
    if (Number(sizeStr || 0) < 1000) continue;
    const parts = file.split("-");
    const direction = parts[0];
    const dialled = digits(parts[1]);
    const timeRaw = parts[4] || ""; // HHMMSS
    if (!matchesAgent(dialled, forms, tails)) continue;
    recs.push({
      file,
      dateDir,
      number: dialled,
      time: timeRaw.length === 6 ? `${timeRaw.slice(0, 2)}:${timeRaw.slice(2, 4)}:${timeRaw.slice(4, 6)}` : timeRaw,
      direction,
      sizeKB: Math.round(Number(sizeStr || 0) / 1024),
    });
  }
  // newest first
  recs.sort((a, b) => (a.time < b.time ? 1 : -1));
  return recs;
}

/**
 * Verify a (dateDir, file) really belongs to this agent, then return a spawned
 * `ssh cat` stream of the wav. Returns null if it fails validation.
 */
export async function getAgentRecordingStream(
  agentUsername: string,
  dateDir: string,
  file: string,
): Promise<NodeJS.ReadableStream | null> {
  if (!DATE_DIR_RE.test(dateDir) || !REC_NAME_RE.test(file)) return null;
  const date = dateDir.replace(/\//g, "-");
  // Re-check ownership against the agent's own recordings for that day.
  const owned = await listAgentRecordings(agentUsername, date);
  if (!owned.some((r) => r.file === file)) return null;

  const child = spawn("ssh", [...sshBase(), `cat ${MONITOR_ROOT}/${dateDir}/${file}`], { stdio: ["ignore", "pipe", "ignore"] });
  return child.stdout;
}

/**
 * Stream a recording by its FILENAME (the CDR `recordingfile`), deriving the
 * date directory from the name (…-YYYYMMDD-HHMMSS-…). No per-agent ownership
 * check — for the manager, who may hear every department. Gate at the route.
 */
export async function getRecordingStreamByFile(file: string): Promise<NodeJS.ReadableStream | null> {
  if (!REC_NAME_RE.test(file)) return null;
  const m = /-(\d{4})(\d{2})(\d{2})-\d{6}-/.exec(file);
  if (!m) return null;
  const dateDir = `${m[1]}/${m[2]}/${m[3]}`;
  if (!DATE_DIR_RE.test(dateDir)) return null;
  // 2026-12-02: the PBX's own recordings bridge (recordings.php on 10.10.2.11, the
  // same one the support page uses). The ssh path below needs /root/.ssh/pbx_prov_key
  // on this server, which is gone, so every manager playback had been failing.
  const viaBridge = await streamFromBridge(file, `${m[1]}-${m[2]}-${m[3]}`);
  if (viaBridge) return viaBridge;
  const child = spawn("ssh", [...sshBase(), `cat ${MONITOR_ROOT}/${dateDir}/${file}`], { stdio: ["ignore", "pipe", "ignore"] });
  return child.stdout;
}

/** The recording through the PBX bridge (token in the Authorization header, never in the URL). */
async function streamFromBridge(file: string, day: string): Promise<NodeJS.ReadableStream | null> {
  const base = process.env.PBX_RECORDINGS_API_URL?.replace(/\/+$/, "");
  const token = process.env.PBX_RECORDINGS_API_TOKEN;
  if (!base || !token) return null;
  try {
    const qs = new URLSearchParams({ file, d: day });
    const res = await fetch(`${base}?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok || !res.body) return null;
    const { Readable } = await import("node:stream");
    return Readable.fromWeb(res.body as unknown as import("node:stream/web").ReadableStream<Uint8Array>);
  } catch {
    return null;
  }
}
