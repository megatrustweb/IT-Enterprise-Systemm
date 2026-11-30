import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { evolutionLine, evolutionLineKeys } from "@/lib/whatsapp-evolution-lines";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";
import { numberTag } from "@/lib/whatsapp-number-tags";
import { listCloudNumbers, upsertCloudNumber, type CloudNumber } from "@/lib/whatsapp-cloud-numbers-db";
import { TeamError, type TeamActor } from "@/lib/team-agents-server";
import {
  digitsOf,
  markRelinkStarted,
  notifyLineEvents,
  observeLines,
  probeEvolutionLine,
  readLineUptime,
  acceptLineNumber,
  type Observation,
  type UptimeEntry,
} from "@/lib/whatsapp-line-uptime";
import type {
  LineHealth,
  LineRow,
  LinesBoardResponse,
  MetaAddResponse,
  MetaDiscoverResponse,
  MetaNumber,
  RelinkState,
} from "@/lib/whatsapp-lines-types";

/**
 * The manager's Lines page, server side: every live WhatsApp line with its real state, how long
 * it has been connected, re-linking a line that WhatsApp unlinked, and (admin only) adding a
 * number from Meta.
 *
 * Guard rails, all enforced here and not in the screen:
 *  - Reading costs one fetchInstances, one tiny lookup per line over its own socket and one
 *    indexed query per line, cached for CACHE_MS however many people have the page open.
 *  - Re-link is refused for a line that is linked and answering, and for one Evolution still
 *    calls "open" but that does not answer (that needs `docker restart evolution_api`, which
 *    drops every line for a minute: the admin's call, never a button). It never logs out,
 *    deletes or restarts anything; it only asks Evolution for the current QR or pairing code.
 *  - The number linked by a re-link is compared with the line's own; a different one is flagged
 *    on the page and on the admin's bell (anyone who scans the QR links THEIR phone).
 *  - Every re-link and every Meta addition is put on the admin's bell with who did it.
 *  - Adding a Meta number is admin-only, starts replies-only unless told otherwise, and never
 *    registers a number that Meta already reports as connected (registering moves it).
 */

const CACHE_MS = 20_000;
const PROBE_TIMEOUT_MS = 8_000;
const EVO_TIMEOUT_MS = 12_000;
const GRAPH_TIMEOUT_MS = 15_000;
const LAST_MESSAGE_WINDOW_DAYS = 14;
const LINE_KEY_RE = /^[a-z0-9_]{2,40}$/;
const USERNAME_RE = /^[a-z0-9._-]{2,40}$/;
/** The Embedded Signup app: MegaChat (Mega Trust Group). Its secret is MEGACHAT_APP_SECRET.
 *  The Birdie number keeps app 1565941428557156 (META_APP_ID / WHATSAPP_CLOUD_APP_SECRET). */
const SIGNUP_APP_ID = "2947837032219906";

const LABELS: Readonly<Record<string, string>> = { birdie_support_2: "الدعم الفني" };
const BRAND_LOGO: Readonly<Record<string, string>> = { birdie: "/Logos/Birdie.jpg", melsya: "/Logos/Melsya.jpg" };

/* ---------------------------------- helpers ------------------------------------ */

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const conflict = (code: string, ar: string, en: string, extra?: Record<string, unknown>) => new TeamError(409, code, ar, en, extra);
const badRequest = (code: string, ar: string, en: string) => new TeamError(400, code, ar, en);

function db(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** "+966 59 549 0006" from digits. */
export function formatNumber(digits: string | null | undefined): string | null {
  const d = String(digits || "").replace(/\D/g, "");
  if (!d) return null;
  const cc = ["966", "971", "20"].find((c) => d.startsWith(c));
  if (!cc) return `+${d}`;
  const rest = d.slice(cc.length);
  if (cc === "20") return `+20 ${rest.slice(0, 3)} ${rest.slice(3, 6)} ${rest.slice(6)}`.trim();
  return `+${cc} ${rest.slice(0, 2)} ${rest.slice(2, 5)} ${rest.slice(5)}`.trim();
}

function lineLabel(key: string, fallback?: string): string {
  return numberTag(key)?.label || LABELS[key] || fallback || key;
}

async function timedFetch(url: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const { timeoutMs = EVO_TIMEOUT_MS, ...rest } = init;
  const started = Date.now();
  const res = await fetch(url, { ...rest, cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
  const json = (await res.json().catch(() => null)) as unknown;
  return { ok: res.ok, status: res.status, json, ms: Date.now() - started };
}

/* --------------------------------- Evolution ----------------------------------- */

type EvoInstance = {
  name?: string;
  connectionStatus?: string | null;
  ownerJid?: string | null;
  disconnectionReasonCode?: number | null;
  disconnectionAt?: string | null;
};

function evoConfig() {
  return { base: (process.env.EVOLUTION_API_BASE || "").replace(/\/+$/, ""), key: process.env.EVOLUTION_API_KEY || "" };
}

async function evo(pathname: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const { base, key } = evoConfig();
  if (!base || !key) throw new TeamError(500, "not_configured", "Evolution مش متظبط على السيرفر", "Evolution is not configured on the server");
  return timedFetch(`${base}${pathname}`, {
    ...init,
    headers: { apikey: key, "Content-Type": "application/json", ...(init.headers || {}) },
  });
}

async function fetchAllInstances(): Promise<EvoInstance[] | null> {
  try {
    const r = await evo("/instance/fetchInstances");
    return Array.isArray(r.json) ? (r.json as EvoInstance[]) : null;
  } catch {
    return null;
  }
}

async function fetchInstance(key: string): Promise<EvoInstance | null | "unreachable"> {
  try {
    const r = await evo(`/instance/fetchInstances?instanceName=${encodeURIComponent(key)}`);
    if (!Array.isArray(r.json)) return r.status === 404 ? null : "unreachable";
    return (r.json as EvoInstance[]).find((i) => i.name === key) || null;
  } catch {
    return "unreachable";
  }
}

const probeLine = (key: string, ownDigits: string) => probeEvolutionLine(key, ownDigits, PROBE_TIMEOUT_MS);

/** The Evolution lines that carry customers: the configured ones plus the support line. */
function evolutionKeys(): string[] {
  return Array.from(new Set([...evolutionLineKeys(), SUPPORT_INSTANCE]));
}

/* --------------------------------- database ------------------------------------ */

/** Last message from a customer (not a group) on a line, within the last two weeks. */
async function lastCustomerMessage(client: SupabaseClient | null, key: string, nowMs: number): Promise<string | null> {
  if (!client) return null;
  try {
    const since = new Date(nowMs - LAST_MESSAGE_WINDOW_DAYS * 86_400_000).toISOString();
    const { data, error } = await client
      .from("whatsapp_messages")
      .select("created_at")
      .eq("direction", "inbound")
      .eq("raw_payload->>instance", key)
      .is("raw_payload->>jid_kind", null)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) return null;
    return (data?.[0] as { created_at?: string } | undefined)?.created_at ?? null;
  } catch {
    return null;
  }
}

/** The 5-minute monitor's verdict per line (it knows working hours and normal volume). */
async function monitorVerdicts(): Promise<Record<string, { health?: string }>> {
  try {
    return JSON.parse(await fs.readFile(path.join(process.cwd(), ".data", "line-health.json"), "utf8"));
  } catch {
    return {};
  }
}

/* ----------------------------------- Meta -------------------------------------- */

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v21.0";

async function graph(pathname: string, token: string, init: RequestInit & { version?: string } = {}) {
  const { version = GRAPH_VERSION, ...rest } = init;
  return timedFetch(`https://graph.facebook.com/${version}${pathname}`, {
    ...rest,
    timeoutMs: GRAPH_TIMEOUT_MS,
    headers: { Authorization: `Bearer ${token}`, ...(rest.headers || {}) },
  });
}

function graphMessage(json: unknown): string {
  const err = (json as { error?: { message?: string; code?: number; error_data?: { details?: string } } } | null)?.error;
  return String(err?.error_data?.details || err?.message || "Meta error").slice(0, 160);
}

function graphCode(json: unknown): number | null {
  const c = (json as { error?: { code?: number } } | null)?.error?.code;
  return typeof c === "number" ? c : null;
}

const sharedToken = () => (process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || "").trim();

/* ------------------------------------ board ------------------------------------ */

let cache: { at: number; lines: LineRow[]; checkedAt: string } | null = null;
let inflight: Promise<{ lines: LineRow[]; checkedAt: string }> | null = null;

function sinceFields(entry: UptimeEntry | undefined, up: boolean | null) {
  if (!entry) return { since: null, sinceIsOutage: false, sinceSource: null } as const;
  // The entry may lag the live check by one confirmation window; show what the entry says,
  // but never a "connected for" counter on a line that is down right now (or the reverse).
  if (up !== null && entry.up !== up) return { since: null, sinceIsOutage: !up, sinceSource: null } as const;
  return { since: entry.since, sinceIsOutage: !entry.up, sinceSource: entry.source } as const;
}

async function evolutionRows(nowMs: number, uptime: Record<string, UptimeEntry>, observations: Observation[]): Promise<LineRow[]> {
  const client = db();
  const [instances, verdicts] = await Promise.all([fetchAllInstances(), monitorVerdicts()]);
  return Promise.all(
    evolutionKeys().map(async (key): Promise<LineRow> => {
      const cfg = evolutionLine(key);
      const brand = cfg?.brand || (key === SUPPORT_INSTANCE ? "birdie" : "");
      const tag = numberTag(key);
      let rec = instances ? instances.find((i) => i.name === key) || null : undefined;
      // A line caught in the routine two-second reconnect looks "connecting": look again once.
      if (rec && rec.connectionStatus !== "open") {
        await new Promise((r) => setTimeout(r, 3_000));
        const again = await fetchInstance(key);
        if (again && again !== "unreachable") rec = again;
      }
      const own = digitsOf(rec?.ownerJid) || uptime[key]?.number || "";
      const [probe, lastMsg] = await Promise.all([
        rec?.connectionStatus === "open" ? probeLine(key, own) : Promise.resolve({ alive: null, ms: null }),
        lastCustomerMessage(client, key, nowMs),
      ]);

      let health: LineHealth;
      let noteAr: string;
      let noteEn: string;
      let up: boolean | null;
      let canRelink = false;
      if (rec === undefined) {
        health = "unknown";
        up = null;
        noteAr = "Evolution مش بيرد دلوقتي — هنحاول تاني بعد شوية";
        noteEn = "Evolution is not answering right now — retrying shortly";
      } else if (rec === null) {
        health = "needs_relink";
        up = false;
        noteAr = "الخط مش موجود في Evolution — محتاج الأدمن يعمله من الأول";
        noteEn = "The line does not exist in Evolution — the admin has to create it";
      } else if (rec.connectionStatus === "open") {
        if (probe.alive === true) {
          up = true;
          const quiet = verdicts[key]?.health === "silent";
          health = quiet ? "quiet" : "connected";
          noteAr = quiet ? "متصل وشغال، بس مفيش رسايل عملاء من فترة أطول من المعتاد" : "متصل وبيستقبل";
          noteEn = quiet ? "Connected and alive, but no customer has written for longer than usual" : "Connected and receiving";
        } else if (probe.alive === false) {
          health = "stuck";
          up = false;
          noteAr = "Evolution بيقول متصل بس الخط مش بيرد — محتاج ريستارت من الأدمن، مش إعادة ربط";
          noteEn = "Evolution says open but the line does not answer — needs the admin's restart, not a re-link";
        } else {
          health = "unknown";
          up = null;
          noteAr = own ? "مقدرتش أتأكد من الخط دلوقتي" : "مفيش رقم مسجل للخط ده عشان أختبره";
          noteEn = own ? "Could not verify the line right now" : "No number on record to test this line with";
        }
      } else {
        health = "needs_relink";
        up = false;
        canRelink = true;
        const logout = rec.disconnectionReasonCode === 401 || rec.disconnectionReasonCode === 403;
        noteAr = logout ? "واتساب فصل الربط — محتاج يتربط تاني من موبايل الخط" : "الخط مش متصل — محتاج يتربط تاني من موبايل الخط";
        noteEn = logout ? "WhatsApp unlinked this device — re-link it from the line's phone" : "The line is not connected — re-link it from the line's phone";
      }
      observations.push({ key, up, number: up ? digitsOf(rec?.ownerJid) : null });
      const entry = uptime[key];
      return {
        key,
        kind: "evolution",
        label: lineLabel(key),
        brand,
        number: formatNumber(own),
        logo: tag?.logo || BRAND_LOGO[brand] || null,
        health,
        noteAr,
        noteEn,
        ...sinceFields(entry, up),
        lastCustomerMessageAt: lastMsg,
        probeMs: probe.ms,
        quality: null,
        replyOnly: Boolean(cfg?.replies_only),
        agents: cfg?.distribute_to?.length || 0,
        canRelink,
        wrongNumber: entry?.wrongNumber ?? null,
      };
    }),
  );
}

async function cloudRows(nowMs: number, uptime: Record<string, UptimeEntry>, observations: Observation[]): Promise<LineRow[]> {
  const client = db();
  const numbers = (await listCloudNumbers().catch(() => [] as CloudNumber[])).filter((n) => n.active !== false && n.phone_number_id);
  return Promise.all(
    numbers.map(async (n): Promise<LineRow> => {
      const token = (n.access_token || "").trim() || sharedToken();
      const [meta, lastMsg] = await Promise.all([
        token
          ? graph(`/${encodeURIComponent(n.phone_number_id)}?fields=display_phone_number,verified_name,quality_rating,status,name_status`, token).catch(() => null)
          : Promise.resolve(null),
        lastCustomerMessage(client, n.key, nowMs),
      ]);
      const j = (meta?.json || null) as Record<string, string> | null;
      let health: LineHealth;
      let noteAr: string;
      let noteEn: string;
      let up: boolean | null;
      if (!meta) {
        health = "unknown";
        up = null;
        noteAr = "ميتا مش بترد دلوقتي";
        noteEn = "Meta is not answering right now";
      } else if (!meta.ok) {
        health = "meta_problem";
        up = false;
        const perm = graphCode(meta.json) === 100 || graphCode(meta.json) === 200;
        noteAr = perm ? "التوكن اللي في السيستم مش شايف الرقم ده في ميتا — الرقم مش متوصل" : `ميتا رجّعت خطأ: ${graphMessage(meta.json)}`;
        noteEn = perm ? "The system's token cannot see this number at Meta — not connected" : `Meta error: ${graphMessage(meta.json)}`;
      } else if (String(j?.status || "").toUpperCase() === "CONNECTED") {
        health = "connected";
        up = true;
        noteAr = "متصل عند ميتا";
        noteEn = "Connected at Meta";
      } else {
        health = "meta_problem";
        up = false;
        noteAr = `ميتا بتقول حالته: ${j?.status || "?"}`;
        noteEn = `Meta reports its status as ${j?.status || "?"}`;
      }
      observations.push({ key: n.key, up, number: up ? digitsOf(j?.display_phone_number || n.display_number) : null });
      const entry = uptime[n.key];
      return {
        key: n.key,
        kind: "cloud",
        label: lineLabel(n.key, n.label),
        brand: n.brand,
        number: formatNumber(digitsOf(j?.display_phone_number || n.display_number)),
        logo: numberTag(n.key)?.logo || BRAND_LOGO[n.brand] || null,
        health,
        noteAr,
        noteEn,
        ...sinceFields(entry, up),
        lastCustomerMessageAt: lastMsg,
        probeMs: meta?.ms ?? null,
        quality: j?.quality_rating || null,
        replyOnly: Boolean(n.replies_only),
        agents: n.distribute_to?.length || 0,
        canRelink: false,
        wrongNumber: entry?.wrongNumber ?? null,
      };
    }),
  );
}

async function computeBoard(): Promise<{ lines: LineRow[]; checkedAt: string }> {
  const nowIso = new Date().toISOString();
  const nowMs = Date.parse(nowIso);
  const uptime = await readLineUptime();
  const observations: Observation[] = [];
  const [evoRows, cloud] = await Promise.all([
    evolutionRows(nowMs, uptime, observations).catch(() => [] as LineRow[]),
    cloudRows(nowMs, uptime, observations).catch(() => [] as LineRow[]),
  ]);
  try {
    const events = await observeLines(observations, nowIso);
    await notifyLineEvents(events, (k) => lineLabel(k));
    // The rows were built from the entries before this check: refresh `since` for any line
    // whose stretch just started (a re-link that completed, a confirmed drop).
    if (events.length || observations.length) {
      const fresh = await readLineUptime();
      for (const row of [...evoRows, ...cloud]) {
        const entry = fresh[row.key];
        const live = row.health === "connected" || row.health === "quiet" ? true : row.health === "unknown" ? null : false;
        Object.assign(row, sinceFields(entry, live), { wrongNumber: entry?.wrongNumber ?? null });
      }
    }
  } catch {
    /* the counter is a nicety: never fail the page over it */
  }
  const order = (r: LineRow) => (r.health === "connected" || r.health === "quiet" ? 1 : 0);
  const lines = [...evoRows, ...cloud].sort((a, b) => order(a) - order(b) || a.label.localeCompare(b.label, "ar"));
  return { lines, checkedAt: nowIso };
}

export async function linesBoard(actor: TeamActor, opts: { fresh?: boolean } = {}): Promise<LinesBoardResponse> {
  const now = Date.now();
  // "Refresh" may skip the cache, but not more often than every few seconds.
  if (cache && now - cache.at < (opts.fresh ? 5_000 : CACHE_MS)) {
    return { ok: true, checkedAt: cache.checkedAt, lines: cache.lines, isOwner: actor.isOwner };
  }
  if (!inflight) {
    inflight = computeBoard()
      .then((r) => {
        cache = { at: Date.now(), ...r };
        return r;
      })
      .finally(() => {
        inflight = null;
      });
  }
  const r = await inflight;
  return { ok: true, checkedAt: r.checkedAt, lines: r.lines, isOwner: actor.isOwner };
}

/* ----------------------------------- re-link ------------------------------------ */

function relinkLine(raw: unknown): string {
  const key = lower(raw);
  if (!LINE_KEY_RE.test(key) || !evolutionKeys().includes(key)) {
    throw badRequest("bad_line", "الخط ده مش من خطوط Evolution", "That is not one of the Evolution lines");
  }
  return key;
}

/** Refuse anything that is not really an unlinked line (see the header). */
async function assertRelinkable(key: string): Promise<EvoInstance> {
  let rec = await fetchInstance(key);
  if (rec === "unreachable") {
    throw new TeamError(503, "evolution_unreachable", "Evolution مش بيرد دلوقتي — جرّب كمان دقيقة", "Evolution is not answering — try again in a minute");
  }
  if (!rec) throw conflict("line_missing", "الخط مش موجود في Evolution — كلّم الأدمن", "The line does not exist in Evolution — ask the admin");
  if (rec.connectionStatus !== "open") {
    // The routine reconnect takes two seconds: make sure this is not one of those.
    await new Promise((r) => setTimeout(r, 3_000));
    const again = await fetchInstance(key);
    if (again && again !== "unreachable") rec = again;
  }
  if (rec.connectionStatus === "open") {
    const probe = await probeLine(key, digitsOf(rec.ownerJid));
    if (probe.alive === false) {
      throw conflict(
        "line_stuck",
        "الخط ده عالق: Evolution بيقول متصل بس مش بيرد. ده محتاج ريستارت من الأدمن، وإعادة الربط مش هتنفع",
        "This line is stuck: Evolution says open but it does not answer. It needs the admin's restart; a re-link would not help",
      );
    }
    throw conflict("already_connected", "الخط ده متصل وشغال — مش هنلمسه", "This line is connected and working — it will not be touched");
  }
  return rec;
}

function connectPayload(json: unknown): { qr: string | null; pairingCode: string | null } {
  const j = (json || {}) as { base64?: string; pairingCode?: string | null; qrcode?: { base64?: string; pairingCode?: string } };
  const qr = j.base64 || j.qrcode?.base64 || null;
  return {
    qr: qr && qr.startsWith("data:image/") ? qr : null,
    pairingCode: j.pairingCode || j.qrcode?.pairingCode || null,
  };
}

export async function startRelink(actor: TeamActor, body: Record<string, unknown>): Promise<RelinkState> {
  const key = relinkLine(body.line);
  const mode = body.mode === "code" ? "code" : "qr";
  const rec = await assertRelinkable(key);
  const uptime = await readLineUptime();
  const expected = uptime[key]?.number || digitsOf(rec.ownerJid);
  if (mode === "code" && !expected) {
    throw conflict("no_number", "مفيش رقم مسجل للخط ده عشان أطلع كود — استخدم الـ QR", "No number on record for a pairing code — use the QR instead");
  }
  const nowIso = new Date().toISOString();
  const first = !uptime[key]?.relink || Date.parse(nowIso) - Date.parse(uptime[key]!.relink!.startedAt) > 10 * 60_000;
  await markRelinkStarted(key, actor.username, actor.displayName, nowIso, expected);
  cache = null;
  const conn = await evo(
    mode === "code" ? `/instance/connect/${encodeURIComponent(key)}?number=${expected}` : `/instance/connect/${encodeURIComponent(key)}`,
  ).catch(() => null);
  if (!conn || !conn.ok) {
    throw new TeamError(502, "connect_failed", "Evolution مرجّعش كود — جرّب تاني بعد دقيقة", "Evolution returned no code — try again in a minute");
  }
  if (first) {
    const client = db();
    await client
      ?.from("admin_activity_notifications")
      .insert({
        actor_username: actor.username,
        actor_display_name: actor.displayName,
        action_type: "whatsapp_relink_started",
        entity_type: "whatsapp_number",
        entity_label: key,
        summary_ar: `🔗 ${actor.displayName} بدأ إعادة ربط خط ${lineLabel(key)} (${formatNumber(expected) || "?"}) بـ${mode === "code" ? "كود" : " QR"} من صفحة الخطوط.`,
        summary_en: `🔗 ${actor.displayName} started re-linking line ${lineLabel(key)} (${formatNumber(expected) || "?"}) with a ${mode === "code" ? "pairing code" : "QR"} from the Lines page.`,
        metadata: { line: key, mode, expected },
      })
      .then(
        () => undefined,
        () => undefined,
      );
  }
  const { qr, pairingCode } = connectPayload(conn.json);
  return { ok: true, line: key, phase: "connecting", qr, pairingCode, expectedNumber: formatNumber(expected), linkedNumber: null, wrongNumber: false };
}

/** Polled every few seconds while the re-link dialog is open. Never opens a new socket. */
export async function pollRelink(actor: TeamActor, lineParam: string | null, modeParam: string | null): Promise<RelinkState> {
  void actor;
  const key = relinkLine(lineParam);
  const rec = await fetchInstance(key);
  if (rec === "unreachable" || !rec) {
    throw new TeamError(503, "evolution_unreachable", "Evolution مش بيرد دلوقتي", "Evolution is not answering right now");
  }
  const uptime = await readLineUptime();
  const expected = uptime[key]?.number || null;
  if (rec.connectionStatus === "open") {
    const got = digitsOf(rec.ownerJid);
    const probe = await probeLine(key, got);
    if (probe.alive !== true) {
      return { ok: true, line: key, phase: "connecting", qr: null, pairingCode: null, expectedNumber: formatNumber(expected), linkedNumber: null, wrongNumber: false };
    }
    const nowIso = new Date().toISOString();
    const events = await observeLines([{ key, up: true, number: got }], nowIso);
    await notifyLineEvents(events, (k) => lineLabel(k));
    cache = null;
    return {
      ok: true,
      line: key,
      phase: "connected",
      qr: null,
      pairingCode: null,
      expectedNumber: formatNumber(expected),
      linkedNumber: formatNumber(got),
      wrongNumber: Boolean(expected && got && expected !== got),
    };
  }
  if (rec.connectionStatus === "connecting") {
    // While connecting, Evolution hands back the CURRENT code without opening a socket. A
    // pairing code is not re-requested here: asking again would replace the one on screen.
    if (modeParam === "code") {
      return { ok: true, line: key, phase: "connecting", qr: null, pairingCode: null, expectedNumber: formatNumber(expected), linkedNumber: null, wrongNumber: false };
    }
    const conn = await evo(`/instance/connect/${encodeURIComponent(key)}`).catch(() => null);
    const { qr } = connectPayload(conn?.json);
    return { ok: true, line: key, phase: "connecting", qr, pairingCode: null, expectedNumber: formatNumber(expected), linkedNumber: null, wrongNumber: false };
  }
  // Closed: Evolution gave up after its last QR. Starting again is the person's choice.
  return { ok: true, line: key, phase: "expired", qr: null, pairingCode: null, expectedNumber: formatNumber(expected), linkedNumber: null, wrongNumber: false };
}

/** Admin: the different number on this line is the right one from now on. */
export async function acceptNumber(actor: TeamActor, body: Record<string, unknown>): Promise<{ ok: true; accepted: boolean }> {
  if (!actor.isOwner) throw new TeamError(403, "owner_only", "ده للأدمن بس", "Admin only");
  const key = lower(body.line);
  if (!LINE_KEY_RE.test(key)) throw badRequest("bad_line", "خط غير معروف", "Unknown line");
  const accepted = await acceptLineNumber(key, new Date().toISOString());
  cache = null;
  return { ok: true, accepted };
}

/* ----------------------------------- Meta (owner) ------------------------------- */

function requireOwner(actor: TeamActor) {
  if (!actor.isOwner) throw new TeamError(403, "owner_only", "إضافة خط من ميتا للأدمن بس", "Adding a Meta line is for the admin only");
}

/** The WABAs the shared token may manage (from its own debug_token), plus the ones already in use. */
async function knownWabas(token: string): Promise<string[]> {
  const ids = new Set<string>();
  for (const n of await listCloudNumbers().catch(() => [] as CloudNumber[])) if (n.waba_id && !n.access_token) ids.add(n.waba_id);
  const dbg = await graph(`/debug_token?input_token=${encodeURIComponent(token)}`, token).catch(() => null);
  const scopes = ((dbg?.json as { data?: { granular_scopes?: Array<{ scope?: string; target_ids?: string[] }> } } | null)?.data?.granular_scopes) || [];
  for (const s of scopes) {
    if (s.scope === "whatsapp_business_management" || s.scope === "whatsapp_business_messaging") for (const id of s.target_ids || []) ids.add(String(id));
  }
  return Array.from(ids).filter((id) => /^\d{5,25}$/.test(id));
}

const NUMBER_FIELDS = "id,display_phone_number,verified_name,status,quality_rating,name_status,platform_type,is_on_biz_app";
const NUMBER_FIELDS_BASIC = "id,display_phone_number,verified_name,status,quality_rating,name_status,platform_type";

/** is_on_biz_app exists from v23 only and not for every token: ask without it if Meta refuses it. */
async function numberQuery(pathname: string, token: string) {
  const sep = pathname.includes("?") ? "&" : "?";
  const full = await graph(`${pathname}${sep}fields=${NUMBER_FIELDS}`, token, { version: "v23.0" }).catch(() => null);
  if (full?.ok) return full;
  const basic = await graph(`${pathname}${sep}fields=${NUMBER_FIELDS_BASIC}`, token).catch(() => null);
  return basic?.ok ? basic : full || basic;
}

async function wabaNumbers(wabaId: string, token: string): Promise<{ numbers: MetaNumber[]; error: string | null }> {
  const [info, list] = await Promise.all([
    graph(`/${wabaId}?fields=name`, token).catch(() => null),
    numberQuery(`/${wabaId}/phone_numbers?limit=50`, token),
  ]);
  if (!list || !list.ok) return { numbers: [], error: `${wabaId}: ${list ? graphMessage(list.json) : "Meta did not answer"}` };
  const wabaName = (info?.json as { name?: string } | null)?.name || null;
  const rows = ((list.json as { data?: Array<Record<string, unknown>> } | null)?.data || []).map((p) => ({
    phone_number_id: String(p.id || ""),
    waba_id: wabaId,
    waba_name: wabaName,
    display_phone_number: String(p.display_phone_number || ""),
    verified_name: (p.verified_name as string) || null,
    status: (p.status as string) || null,
    quality_rating: (p.quality_rating as string) || null,
    name_status: (p.name_status as string) || null,
    platform_type: (p.platform_type as string) || null,
    is_on_biz_app: typeof p.is_on_biz_app === "boolean" ? (p.is_on_biz_app as boolean) : null,
    addedAs: null as string | null,
  }));
  return { numbers: rows, error: null };
}

export async function discoverMetaNumbers(actor: TeamActor): Promise<MetaDiscoverResponse> {
  requireOwner(actor);
  const token = sharedToken();
  if (!token) throw new TeamError(500, "not_configured", "توكن ميتا مش متظبط", "The Meta token is not configured");
  const wabas = await knownWabas(token);
  const existing = await listCloudNumbers().catch(() => [] as CloudNumber[]);
  const results = await Promise.all(wabas.map((w) => wabaNumbers(w, token)));
  const numbers = results.flatMap((r) => r.numbers);
  for (const n of numbers) n.addedAs = existing.find((e) => e.phone_number_id === n.phone_number_id)?.key || null;
  return { ok: true, numbers, wabaErrors: results.map((r) => r.error).filter((e): e is string => Boolean(e)) };
}

/** Embedded Signup hands the browser a one-time code; only the server may trade it for a token. */
async function exchangeSignupCode(code: string): Promise<string> {
  // The code is minted for the MegaChat app, so only MegaChat's id + secret can trade it.
  const appId = SIGNUP_APP_ID;
  const secret = (process.env.MEGACHAT_APP_SECRET || "").trim();
  if (!secret) throw new TeamError(500, "not_configured", "سر تطبيق MegaChat مش متظبط", "The MegaChat app secret is not configured");
  const url =
    `https://graph.facebook.com/${GRAPH_VERSION}/oauth/access_token?client_id=${encodeURIComponent(appId)}` +
    `&client_secret=${encodeURIComponent(secret)}&code=${encodeURIComponent(code)}`;
  const r = await timedFetch(url, { timeoutMs: GRAPH_TIMEOUT_MS }).catch(() => null);
  const token = (r?.json as { access_token?: string } | null)?.access_token;
  if (!r?.ok || !token) {
    throw conflict("signup_exchange_failed", `ميتا رفضت كود الربط: ${r ? graphMessage(r.json) : "مفيش رد"}`, `Meta refused the signup code: ${r ? graphMessage(r.json) : "no answer"}`);
  }
  return token;
}

async function validAgents(usernames: unknown): Promise<string[]> {
  const list = Array.isArray(usernames) ? Array.from(new Set(usernames.map(lower))).filter((u) => USERNAME_RE.test(u)) : [];
  if (!list.length) return [];
  const client = db();
  if (!client) throw new TeamError(500, "not_configured", "السيرفر مش متظبط (Supabase)", "The server is not configured (Supabase)");
  const { data, error } = await client.from("call_center_agents").select("username, status").in("username", list);
  if (error) throw new TeamError(503, "db_unavailable", "مش قادر أتأكد من الإيجنتس دلوقتي", "Could not check the agents right now");
  const active = new Set((data || []).filter((r: { status?: string }) => lower(r.status) === "active").map((r: { username: string }) => lower(r.username)));
  const missing = list.filter((u) => !active.has(u));
  if (missing.length) throw badRequest("bad_agents", `الإيجنتس دول مش موجودين أو موقوفين: ${missing.join("، ")}`, `These agents do not exist or are paused: ${missing.join(", ")}`);
  return list;
}

export async function addMetaNumber(actor: TeamActor, body: Record<string, unknown>): Promise<MetaAddResponse> {
  requireOwner(actor);
  const pnid = String(body.phone_number_id || "").trim();
  const waba = String(body.waba_id || "").trim();
  if (!/^\d{5,25}$/.test(pnid) || !/^\d{5,25}$/.test(waba)) throw badRequest("bad_ids", "رقم الـ Phone Number ID أو الـ WABA غلط", "Bad Phone Number ID or WABA id");
  const brand = lower(body.brand);
  if (!["birdie", "melsya", "sanad", "uae"].includes(brand)) throw badRequest("bad_brand", "اختار البراند", "Pick the brand");
  const country = String(body.country || "").toUpperCase();
  if (!["SA", "EG", "AE"].includes(country)) throw badRequest("bad_country", "اختار الدولة", "Pick the country");
  const label = String(body.label || "").trim().slice(0, 60);
  const pin = String(body.pin || "").trim();
  if (pin && !/^\d{6}$/.test(pin)) throw badRequest("bad_pin", "الـ PIN لازم 6 أرقام", "The PIN must be 6 digits");
  const agents = await validAgents(body.distribute_to);
  const repliesOnly = body.replies_only !== false;

  const existing = await listCloudNumbers().catch(() => [] as CloudNumber[]);
  const already = existing.find((n) => n.phone_number_id === pnid);
  if (already) throw conflict("already_added", `الرقم ده متضاف بالفعل باسم ${already.key}`, `This number is already added as ${already.key}`);

  const signupCode = String(body.signupCode || "").trim();
  const ownToken = signupCode ? await exchangeSignupCode(signupCode) : null;
  const token = ownToken || sharedToken();
  if (!token) throw new TeamError(500, "not_configured", "توكن ميتا مش متظبط", "The Meta token is not configured");

  // Meta's own view of the number, with the token that will drive it.
  const info = await numberQuery(`/${pnid}`, token);
  if (!info || !info.ok) {
    throw conflict("meta_cannot_see", `التوكن مش شايف الرقم ده: ${info ? graphMessage(info.json) : "ميتا مش بترد"}`, `The token cannot see this number: ${info ? graphMessage(info.json) : "Meta did not answer"}`);
  }
  const num = info.json as Record<string, unknown>;
  const status = String(num.status || "").toUpperCase();
  const onApp = num.is_on_biz_app === true;

  // Registering moves a number onto this Cloud API host. Never for one already connected, and
  // never for a Coexistence number (it lives on the Business app and is not registered).
  let registered = false;
  if (status !== "CONNECTED" && !onApp) {
    if (!pin) {
      throw conflict("pin_required", "الرقم ده لسه مش متسجل عند ميتا — اكتب الـ PIN بتاع التحقق بخطوتين (6 أرقام)", "This number is not registered yet — enter its two-step verification PIN (6 digits)", { metaStatus: status });
    }
    const reg = await graph(`/${pnid}/register`, token, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", pin }),
    }).catch(() => null);
    if (!reg || !reg.ok) throw conflict("register_failed", `ميتا رفضت التسجيل: ${reg ? graphMessage(reg.json) : "مفيش رد"}`, `Meta refused the registration: ${reg ? graphMessage(reg.json) : "no answer"}`);
    registered = true;
  }

  // Our app must be subscribed to the number's WABA, or its messages never reach the webhook.
  // Subscribing adds this app; it does not remove any other app already subscribed.
  const sub = await graph(`/${waba}/subscribed_apps`, token, { method: "POST" }).catch(() => null);
  const subscribed = Boolean(sub?.ok);
  if (!subscribed) {
    throw conflict("subscribe_failed", `ميتا رفضت ربط الويب هوك: ${sub ? graphMessage(sub.json) : "مفيش رد"}`, `Meta refused the webhook subscription: ${sub ? graphMessage(sub.json) : "no answer"}`);
  }

  const base = `${brand}_${country.toLowerCase()}`;
  let key = base;
  for (let i = 2; existing.some((n) => n.key === key); i++) key = `${base}_${i}`;
  const display = digitsOf(num.display_phone_number);
  const saved = await upsertCloudNumber({
    key,
    phone_number_id: pnid,
    waba_id: waba,
    display_number: display ? `+${display}` : "",
    country: country as CloudNumber["country"],
    brand: brand as CloudNumber["brand"],
    label: label || String(num.verified_name || key),
    active: true,
    distribute_to: agents,
    replies_only: repliesOnly,
    ...(ownToken ? { access_token: ownToken } : {}),
  });
  if (!saved.ok) throw new TeamError(500, "save_failed", "مقدرتش أحفظ الرقم", "Could not save the number");
  cache = null;

  const client = db();
  await client
    ?.from("admin_activity_notifications")
    .insert({
      actor_username: actor.username,
      actor_display_name: actor.displayName,
      action_type: "whatsapp_meta_line_added",
      entity_type: "whatsapp_number",
      entity_label: key,
      summary_ar: `➕ اتضاف خط ميتا ${formatNumber(display) || pnid} باسم ${key} (${brand}${repliesOnly ? "، رد بس" : ""}، ${agents.length} إيجنت).`,
      summary_en: `➕ Meta line ${formatNumber(display) || pnid} added as ${key} (${brand}${repliesOnly ? ", replies only" : ""}, ${agents.length} agents).`,
      metadata: { key, phone_number_id: pnid, waba_id: waba, registered, ownToken: Boolean(ownToken) },
    })
    .then(
      () => undefined,
      () => undefined,
    );
  return { ok: true, key, registered, subscribed, usesOwnToken: Boolean(ownToken) };
}
