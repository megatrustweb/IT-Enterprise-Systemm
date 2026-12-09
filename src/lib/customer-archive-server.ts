import { NextResponse, type NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { evolutionLine } from "@/lib/whatsapp-evolution-lines";

/**
 * The customer archive (Asmaa Ahmed, operations & specialists manager), 2026-11-24.
 *
 * Every customer from a line's phone backup (first: Melsya, line melsya_2, its number ends
 * in 08), who already sits with an agent and who doesn't, and the distribution of the
 * free ones to the brand's specialists. The data and every write live in the database
 * (sql: wa_archive_* tables and functions, service_role only); this file is the gate,
 * the input cleaning and the split between specialists.
 *
 * Who may use it: the owner (session r=admin) and the archive managers below, checked
 * live against call_center_agents (an account paused since its cookie was issued is out).
 * Writes also need a same-origin JSON request.
 *
 * What a distribution does, per customer, in one database transaction: the backup chat is
 * copied into whatsapp_messages on the line (deduped on wa_message_id), the conversation
 * row is created on the line with unread 1, and customer_owners gets the specialist
 * (assigned_by 'archive:<batch>'). Nothing is sent to the customer; no notification.
 * A customer who already has an owner is never touched. Undo reverses exactly those rows,
 * except for customers the specialist has already written to.
 */

export const ARCHIVE_MANAGER_USERNAMES: ReadonlySet<string> = new Set(["asmaa.ahmed"]);

type LineConfig = { brand: string; line: string; tail: string; viewOnly?: boolean };
/**
 * Brands whose backup is loaded. Mismon and Iboria join when their backups are pulled.
 *
 * viewOnly (2026-12-01): a phone backup that is shown and never distributed. Sayed's
 * (Birdie) and Engy's (Melsya) phones are not system lines, so a distribution would have
 * no line to put the chat on. Their routes read only: count/plan/distribute/deliver/undo
 * answer 403, and agents/history are empty. Their rows sit under their own archive line,
 * so Melsya's numbers are untouched.
 */
const LINES: Record<string, LineConfig> = {
  melsya: { brand: "melsya", line: "melsya_2", tail: "08" },
  sayed: { brand: "birdie", line: "bk_sayed_birdie", tail: "", viewOnly: true },
  engy: { brand: "melsya", line: "bk_engy_melsya", tail: "06", viewOnly: true },
};

const COUNTRY_LABELS: Record<string, string> = {
  "966": "السعودية",
  "971": "الإمارات",
  "965": "الكويت",
  "974": "قطر",
  "973": "البحرين",
  "968": "عُمان",
  "20": "مصر",
  "967": "اليمن",
  "962": "الأردن",
  "964": "العراق",
  other: "دول تانية",
};

/** One distribution, now: at most this many customers (more must go as daily batches). */
const MAX_NOW = 1000;
/** One distribution in daily batches: at most this many customers in total. */
const MAX_DAILY = 5000;
const MAX_PER_DAY = 50;
/** Messages copied per database call: keeps each call far inside the 8 s statement timeout. */
const DELIVER_BUDGET = 3000;
/** How long one HTTP request keeps delivering before it answers "still going". */
const DELIVER_WINDOW_MS = 20_000;

const NO_STORE = { "Cache-Control": "no-store" };

export class ArchiveError extends Error {
  constructor(
    public status: number,
    public code: string,
    public messageAr: string,
    public messageEn: string,
  ) {
    super(messageEn);
  }
}

function apiError(status: number, code: string, ar: string, en: string) {
  return NextResponse.json({ ok: false, code, error: ar, messageAr: ar, messageEn: en }, { status, headers: NO_STORE });
}

let client: SupabaseClient | null = null;
function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new ArchiveError(500, "not_configured", "السيرفر مش متظبط (Supabase)", "The server is not configured (Supabase)");
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args);
  if (error) {
    console.error(`[customer-archive] ${fn} failed:`, error.message);
    throw new ArchiveError(503, "db_error", "قاعدة البيانات مردتش — جرّبي تاني", "The database did not answer — please try again");
  }
  return data as T;
}

/* ------------------------------------- the gate ------------------------------------- */

export type ArchiveActor = { username: string; name: string; isOwner: boolean };

async function requireArchiveManager(request: NextRequest): Promise<ArchiveActor> {
  const session = readSession(request);
  if (!session?.u) throw new ArchiveError(401, "unauthorized", "لازم تسجّلي دخول الأول", "Please sign in first");
  const username = String(session.u).trim().toLowerCase();
  if (String(session.r || "").toLowerCase() === "admin") {
    return { username, name: String(session.n || "Owner"), isOwner: true };
  }
  if (!ARCHIVE_MANAGER_USERNAMES.has(username)) {
    throw new ArchiveError(403, "forbidden", "الصفحة دي لمديرة الأوبريشن بس", "This page is for the operations manager only");
  }
  const { data, error } = await db().from("call_center_agents").select("status, display_name").eq("username", username).maybeSingle();
  if (error) throw new ArchiveError(503, "auth_unavailable", "مش قادر أتأكد من حسابك دلوقتي — جرّبي تاني", "Could not verify your account right now — try again");
  const row = data as { status?: string | null; display_name?: string | null } | null;
  if (!row || String(row.status || "").toLowerCase() !== "active") {
    throw new ArchiveError(403, "forbidden", "الحساب ده مش مفعّل", "This account is not active");
  }
  return { username, name: String(row.display_name || session.n || username), isOwner: false };
}

function refuseForeignWrite(request: NextRequest) {
  const type = String(request.headers.get("content-type") || "").toLowerCase();
  if (!type.startsWith("application/json")) throw new ArchiveError(415, "bad_content_type", "الطلب لازم يكون JSON", "The request must be JSON");
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site.toLowerCase() !== "same-origin") {
    throw new ArchiveError(403, "bad_origin", "الطلب ده مش جاي من صفحة السيستم نفسها — اتمنع", "This request did not come from the system's own page — refused");
  }
}

function lineFor(brand: unknown): LineConfig {
  const key = String(brand || "melsya").trim().toLowerCase();
  const line = LINES[key];
  if (!line) throw new ArchiveError(404, "no_backup", "لسه مفيش باك أب للبراند ده", "No backup for this brand yet");
  return line;
}

/* ---------------------------------- input cleaning ---------------------------------- */

type Filters = {
  status: string;
  year?: number;
  from: string;
  to: string;
  cc: string;
  min_msgs: number;
  wrote: boolean;
  waiting: boolean;
  q: string;
};
const STATUSES = new Set(["all", "free", "owned", "given", "scheduled"]);
const SORTS = new Set(["new", "old", "most", "inbound", "random"]);

function truthy(v: unknown): boolean {
  return v === true || v === 1 || v === "1" || v === "true";
}
function isoDay(v: unknown): string {
  const s = String(v ?? "");
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) ? s : "";
}

function cleanFilters(raw: unknown): Filters {
  const f = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const year = /^(19|20)\d{2}$/.test(String(f.year ?? "")) ? Number(f.year) : undefined;
  const cc = String(f.cc ?? "");
  return {
    status: STATUSES.has(String(f.status)) ? String(f.status) : "all",
    ...(year ? { year } : {}),
    from: isoDay(f.from),
    to: isoDay(f.to),
    cc: /^(\d{1,4}|other)$/.test(cc) ? cc : "",
    min_msgs: Math.max(0, Math.min(100_000, Math.floor(Number(f.min_msgs) || 0))),
    wrote: truthy(f.wrote),
    waiting: truthy(f.waiting),
    q: String(f.q ?? "").replace(/\D/g, "").slice(0, 15),
  };
}
function cleanSort(v: unknown): string {
  return SORTS.has(String(v)) ? String(v) : "new";
}
function cleanPhones(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return Array.from(new Set(v.map((p) => String(p ?? "").replace(/\D/g, "")).filter((p) => p.length >= 8 && p.length <= 15))).slice(0, MAX_DAILY);
}

/* --------------------------------------- reads -------------------------------------- */

const summaryCache = new Map<string, { at: number; data: Record<string, unknown> }>();
const SUMMARY_TTL_MS = 15_000;

async function summary(line: LineConfig) {
  const hit = summaryCache.get(line.line);
  let data: Record<string, unknown>;
  if (hit && Date.now() - hit.at < SUMMARY_TTL_MS) {
    data = hit.data;
  } else {
    data = await rpc<Record<string, unknown>>("wa_archive_summary", { p_line: line.line });
    summaryCache.set(line.line, { at: Date.now(), data });
  }
  const countries = Array.isArray(data.countries) ? (data.countries as { cc: string }[]) : [];
  if (line.viewOnly) {
    return {
      ...data,
      countries: countries.map((c) => ({ ...c, label: COUNTRY_LABELS[c.cc] || c.cc })),
      line: { key: line.line, tail: line.tail, replies_only: false, free_reply: false, view_only: true },
    };
  }
  const cfg = evolutionLine(line.line);
  return {
    ...data,
    countries: countries.map((c) => ({ ...c, label: COUNTRY_LABELS[c.cc] || c.cc })),
    line: {
      key: line.line,
      tail: line.tail,
      replies_only: Boolean(cfg?.replies_only),
      free_reply: Boolean(cfg && (!cfg.replies_only || cfg.free_reply)),
    },
  };
}

type AgentInfo = { username: string; name: string; status: string; current: number; given: number; scheduled: number; given_today: number; total: number };

async function agents(line: LineConfig): Promise<AgentInfo[]> {
  if (line.viewOnly) return [];
  const rows = await rpc<AgentInfo[]>("wa_archive_agents", { p_brand: line.brand });
  return Array.isArray(rows) ? rows : [];
}

async function pool(line: LineConfig, params: URLSearchParams) {
  const filters = cleanFilters(Object.fromEntries(params.entries()));
  const offset = Math.max(0, Math.min(1_000_000, Math.floor(Number(params.get("offset")) || 0)));
  const limit = Math.max(1, Math.min(200, Math.floor(Number(params.get("limit")) || 50)));
  return rpc<{ total: number; items: unknown[] }>("wa_archive_pool", {
    p_line: line.line,
    f: filters,
    p_sort: cleanSort(params.get("sort")),
    p_offset: offset,
    p_limit: limit,
  });
}

async function history(line: LineConfig) {
  if (line.viewOnly) return [];
  const rows = await rpc<unknown[]>("wa_archive_history", { p_line: line.line });
  return Array.isArray(rows) ? rows : [];
}

async function chat(line: LineConfig, params: URLSearchParams) {
  const phone = String(params.get("phone") || "").replace(/\D/g, "");
  if (phone.length < 8 || phone.length > 15) throw new ArchiveError(400, "bad_phone", "رقم غير صالح", "Invalid number");
  const before = Number(params.get("before"));
  const data = await rpc<{ customer: unknown }>("wa_archive_chat", {
    p_line: line.line,
    p_phone: phone,
    p_before: Number.isFinite(before) && before > 0 ? new Date(before).toISOString() : null,
  });
  if (!data?.customer) throw new ArchiveError(404, "not_found", "العميل ده مش في الأرشيف", "Not in the archive");
  return data;
}

async function thumb(line: LineConfig, params: URLSearchParams): Promise<NextResponse> {
  const id = Number(params.get("id"));
  if (!Number.isSafeInteger(id) || id <= 0) return new NextResponse(null, { status: 404 });
  const b64 = await rpc<string | null>("wa_archive_thumb", { p_line: line.line, p_id: id });
  if (!b64) return new NextResponse(null, { status: 404 });
  return new NextResponse(Buffer.from(b64, "base64"), {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}

/* ------------------------------------ distribution ---------------------------------- */

type Pick = { phone: string; last_at: string; msgs: number; inbound: number };
type Assigned = Pick & { agent: string; day: number };
type PlanAgent = { username: string; name: string; n: number; before: number; after: number; first_day: number; days: number };

type Allocation = { rows: Assigned[]; plan: PlanAgent[]; perDay: number; mode: "now" | "daily"; split: string; filters: Filters | { phones: number }; want: number };

async function allocate(line: LineConfig, body: Record<string, unknown>): Promise<Allocation> {
  const all = await agents(line);
  const asked = Array.isArray(body.agents) ? body.agents.map((u) => String(u).trim().toLowerCase()) : [];
  const chosen = all.filter((a) => a.status === "active" && asked.includes(a.username));
  if (!chosen.length) throw new ArchiveError(400, "no_agents", "اختاري أخصائية واحدة على الأقل", "Pick at least one specialist");

  const split = body.split === "load" || body.split === "custom" ? String(body.split) : "equal";
  const customRaw = body.custom && typeof body.custom === "object" ? (body.custom as Record<string, unknown>) : {};
  const custom: Record<string, number> = {};
  for (const a of chosen) custom[a.username] = Math.max(0, Math.floor(Number(customRaw[a.username]) || 0));

  const schedule = body.schedule && typeof body.schedule === "object" ? (body.schedule as Record<string, unknown>) : {};
  const mode: "now" | "daily" = schedule.mode === "daily" ? "daily" : "now";
  const perDay = mode === "daily" ? Math.max(1, Math.min(MAX_PER_DAY, Math.floor(Number(schedule.per_day) || 0))) : 0;

  const phones = cleanPhones(body.phones);
  const bySelection = phones.length > 0;
  const want = bySelection
    ? phones.length
    : split === "custom"
      ? chosen.reduce((s, a) => s + custom[a.username], 0)
      : Math.max(0, Math.floor(Number(body.count) || 0));
  if (!want) throw new ArchiveError(400, "no_count", "حددي عدد العملاء", "Set how many customers");
  const cap = mode === "now" ? MAX_NOW : MAX_DAILY;
  if (want > cap) {
    throw new ArchiveError(
      400,
      "too_many",
      mode === "now"
        ? `مرة واحدة آخرها ${cap.toLocaleString("en-US")} عميل — للأكتر اختاري «على دفعات يومية»`
        : `الدفعة الواحدة آخرها ${cap.toLocaleString("en-US")} عميل`,
      mode === "now" ? `At most ${cap} at once — use daily batches for more` : `At most ${cap} per distribution`,
    );
  }

  const filters = bySelection ? { phones: phones.length } : cleanFilters(body.filters);
  const picked = await rpc<Pick[]>("wa_archive_pick", {
    p_line: line.line,
    f: bySelection ? {} : filters,
    p_sort: cleanSort((body.filters as Record<string, unknown> | undefined)?.sort),
    p_phones: bySelection ? phones : null,
    p_limit: want,
  });
  const rows = Array.isArray(picked) ? picked : [];
  if (!rows.length) throw new ArchiveError(400, "none_free", "مفيش عملاء متاحين بالاختيار ده", "No available customers match");

  // How many each one gets.
  const n = rows.length;
  const load: Record<string, number> = {};
  const share: Record<string, number> = {};
  for (const a of chosen) {
    load[a.username] = a.total + a.scheduled;
    share[a.username] = 0;
  }
  if (split === "custom" && !bySelection) {
    let left = n;
    for (const a of chosen) {
      const k = Math.min(custom[a.username], left);
      share[a.username] = k;
      left -= k;
    }
  } else if (split === "load") {
    const cur = { ...load };
    for (let i = 0; i < n; i += 1) {
      let best = chosen[0].username;
      for (const a of chosen) {
        const u = a.username;
        if (cur[u] < cur[best] || (cur[u] === cur[best] && u < best)) best = u;
      }
      share[best] += 1;
      cur[best] += 1;
    }
  } else {
    const base = Math.floor(n / chosen.length);
    const extra = n % chosen.length;
    chosen.forEach((a, i) => {
      share[a.username] = base + (i < extra ? 1 : 0);
    });
  }

  // Handed out round-robin, so every specialist gets a mix of the list, not one end of it.
  const users = chosen.map((a) => a.username);
  const left = { ...share };
  const order: string[] = [];
  const target = users.reduce((s, u) => s + share[u], 0);
  for (let i = 0; order.length < target; i += 1) {
    const u = users[i % users.length];
    if (left[u] > 0) {
      order.push(u);
      left[u] -= 1;
    }
  }
  const seen: Record<string, number> = Object.fromEntries(users.map((u) => [u, 0]));
  const assigned: Assigned[] = order.map((u, i) => {
    const day = perDay ? Math.floor(seen[u] / perDay) : 0;
    seen[u] += 1;
    return { ...rows[i], agent: u, day };
  });

  const plan: PlanAgent[] = chosen.map((a) => {
    const k = share[a.username];
    return {
      username: a.username,
      name: a.name,
      n: k,
      before: load[a.username],
      after: load[a.username] + k,
      first_day: perDay ? Math.min(k, perDay) : k,
      days: perDay && k ? Math.ceil(k / perDay) : k ? 1 : 0,
    };
  });
  return { rows: assigned, plan, perDay, mode, split, filters, want };
}

async function count(line: LineConfig, body: Record<string, unknown>) {
  const free = await rpc<number>("wa_archive_count", { p_line: line.line, f: cleanFilters(body.filters) });
  return { free: Number(free) || 0 };
}

async function plan(line: LineConfig, body: Record<string, unknown>) {
  try {
    const a = await allocate(line, body);
    const ts = a.rows.map((r) => Date.parse(r.last_at));
    return {
      total: a.rows.length,
      agents: a.plan,
      days: Math.max(0, ...a.plan.map((p) => p.days)),
      range: { min: Math.min(...ts), max: Math.max(...ts) },
      with_inbound: a.rows.filter((r) => r.inbound > 0).length,
      msgs: a.rows.reduce((s, r) => s + (Number(r.msgs) || 0), 0),
      sample: a.rows.slice(0, 30).map((r) => ({ phone: r.phone, last_ts: Date.parse(r.last_at), msgs: r.msgs, agent: r.agent, day: r.day })),
    };
  } catch (err) {
    // The review step shows this as its message.
    if (err instanceof ArchiveError && err.status === 400) return { error: err.messageAr };
    throw err;
  }
}

type DeliverResult = { delivered: number; kept: number; returned: number; remaining: number };

async function deliverFor(batch: number | null, windowMs = DELIVER_WINDOW_MS): Promise<DeliverResult> {
  const total: DeliverResult = { delivered: 0, kept: 0, returned: 0, remaining: 0 };
  const started = Date.now();
  for (;;) {
    const r = await rpc<DeliverResult>("wa_archive_deliver", { p_batch: batch, p_budget: DELIVER_BUDGET });
    total.delivered += Number(r?.delivered) || 0;
    total.kept += Number(r?.kept) || 0;
    total.returned += Number(r?.returned) || 0;
    total.remaining = Number(r?.remaining) || 0;
    const progressed = (Number(r?.delivered) || 0) + (Number(r?.kept) || 0) + (Number(r?.returned) || 0) > 0;
    if (!total.remaining || !progressed || Date.now() - started > windowMs) break;
  }
  return total;
}

async function distribute(line: LineConfig, body: Record<string, unknown>, actor: ArchiveActor) {
  const a = await allocate(line, body);
  const label = String(body.label ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 80);
  const created = await rpc<{ ok: boolean; batch?: number; n?: number; error?: string }>("wa_archive_create_batch", {
    p_line: line.line,
    p_brand: line.brand,
    p_by: actor.username,
    p_by_name: actor.name,
    p_label: label,
    p_mode: a.mode,
    p_per_day: a.perDay,
    p_split: a.split,
    p_filters: a.filters,
    p_plan: a.plan,
    p_rows: a.rows.map((r) => ({ phone: r.phone, agent: r.agent, day: r.day })),
  });
  summaryCache.delete(line.line);
  if (!created?.ok || !created.batch) {
    return { ok: false, error: "العملاء دول اتوزعوا أو اتسجلوا على حد من شوية — حدّثي الصفحة وجرّبي تاني" };
  }
  console.log(`[customer-archive] batch ${created.batch} by ${actor.username}: ${created.n} customers, ${a.mode}${a.perDay ? `/${a.perDay}` : ""}, ${a.split}`);
  const d = await deliverFor(created.batch);
  summaryCache.delete(line.line);
  return { ok: true, batch: created.batch, n: created.n, agents: a.plan, ...d, scheduled: (created.n || 0) - d.delivered - d.kept - d.returned - d.remaining };
}

async function deliver(line: LineConfig, body: Record<string, unknown>) {
  const batch = Math.floor(Number(body.batch));
  if (!Number.isSafeInteger(batch) || batch <= 0) throw new ArchiveError(400, "bad_batch", "دفعة غير معروفة", "Unknown batch");
  const d = await deliverFor(batch);
  summaryCache.delete(line.line);
  return { ok: true, ...d };
}

async function undo(line: LineConfig, body: Record<string, unknown>, actor: ArchiveActor) {
  const batch = Math.floor(Number(body.batch));
  if (!Number.isSafeInteger(batch) || batch <= 0) throw new ArchiveError(400, "bad_batch", "دفعة غير معروفة", "Unknown batch");
  const r = await rpc<{ ok: boolean; removed: number; kept: number; unscheduled: number }>("wa_archive_undo", { p_batch: batch, p_by: actor.username });
  summaryCache.delete(line.line);
  console.log(`[customer-archive] undo batch ${batch} by ${actor.username}: removed ${r?.removed}, kept ${r?.kept}, unscheduled ${r?.unscheduled}`);
  return { ok: true, ...r };
}

/* -------------------------------------- the route ----------------------------------- */

export async function archiveRoute(request: NextRequest, path: string[]): Promise<NextResponse> {
  try {
    const method = String(request.method || "GET").toUpperCase();
    const action = path.join("/");
    if (method === "POST") refuseForeignWrite(request);
    const actor = await requireArchiveManager(request);
    const params = request.nextUrl.searchParams;

    if (method === "GET") {
      const line = lineFor(params.get("brand"));
      if (action === "summary") return NextResponse.json(await summary(line), { headers: NO_STORE });
      if (action === "agents") return NextResponse.json(await agents(line), { headers: NO_STORE });
      if (action === "pool") return NextResponse.json(await pool(line, params), { headers: NO_STORE });
      if (action === "history") return NextResponse.json(await history(line), { headers: NO_STORE });
      if (action === "chat") return NextResponse.json(await chat(line, params), { headers: NO_STORE });
      if (action === "thumb") return await thumb(line, params);
      return apiError(404, "not_found", "مش موجود", "Not found");
    }

    if (method === "POST") {
      const parsed: unknown = await request.json().catch(() => null);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return apiError(400, "bad_request", "الطلب مش مفهوم", "The request body is not valid JSON");
      }
      const body = parsed as Record<string, unknown>;
      const line = lineFor(body.brand);
      if (line.viewOnly) {
        return apiError(403, "view_only", "الباك أب ده للعرض بس — مفيش توزيع منه", "This backup is view-only — nothing is distributed from it");
      }
      if (action === "count") return NextResponse.json(await count(line, body), { headers: NO_STORE });
      if (action === "plan") return NextResponse.json(await plan(line, body), { headers: NO_STORE });
      if (action === "distribute") return NextResponse.json(await distribute(line, body, actor), { headers: NO_STORE });
      if (action === "deliver") return NextResponse.json(await deliver(line, body), { headers: NO_STORE });
      if (action === "undo") return NextResponse.json(await undo(line, body, actor), { headers: NO_STORE });
      return apiError(404, "not_found", "مش موجود", "Not found");
    }

    return apiError(405, "method_not_allowed", "مش مسموح", "Method not allowed");
  } catch (err) {
    if (err instanceof ArchiveError) return apiError(err.status, err.code, err.messageAr, err.messageEn);
    console.error("[customer-archive] unexpected error:", err instanceof Error ? err.message : String(err));
    return apiError(500, "server_error", "حصلت مشكلة في السيرفر — جرّبي تاني", "Server error — please try again");
  }
}
