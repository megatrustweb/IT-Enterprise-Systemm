import { createHash, randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { selectAllPages, selectInChunks } from "@/lib/supabase-chunk";
import { SESSION_COOKIE } from "@/lib/session";
import { requireTeamManager } from "@/lib/team-agents-server";
import type {
  LiveAgent,
  LiveConversation,
  LiveEvent,
  LiveKpis,
  LiveLine,
  LiveResponse,
  LiveSnapshot,
  LiveSource,
  LiveTeam,
} from "@/lib/live-dashboard-types";

/**
 * The Live Dashboard, server side: what happened in MegaChat in the last few seconds, and the
 * picture around it (teams, who is waiting, how fast we answer).
 *
 * The rule this file is built around: it must cost the running system nothing it would notice.
 *
 *  - Nothing runs in the background. The feed refreshes only inside a request, so with nobody
 *    watching it does no work at all.
 *  - However many managers have the page open, the database sees at most ONE message query
 *    every POLL_MS (indexed on created_at, a few dozen rows) and one picture query every
 *    SNAPSHOT_MS (the last 24 hours, under a thousand rows). Every viewer reads the same cache.
 *  - Customer lookups go through selectInChunks: an unbatched `.in()` over a few hundred phones
 *    is the URL-length 502 that once emptied two agents' inboxes.
 *  - The gate is the Agents page's own (owner, or a call-center manager confirmed against the
 *    live row), but a confirmed session is remembered for GATE_TTL_MS: a page that asks every
 *    few seconds would otherwise run the gate's four lookups every few seconds per viewer.
 *  - What leaves the server carries no phone number and no message text: an opaque customer
 *    key, the last three digits, the line, the owner and the ad platform.
 */

const POLL_MS = 3_000;
const SNAPSHOT_MS = 30_000;
const KEEP_MS = 2 * 60 * 60_000;
const HISTORY_MS = 60 * 60_000;
/** Messages can be written a little after their created_at; look back this far each poll. */
const OVERLAP_MS = 10 * 60_000;
const OWNER_TTL_MS = 60_000;
const WAITING_RECHECK_MS = 10_000;
const AGENTS_TTL_MS = 5 * 60_000;
const GATE_TTL_MS = 60_000;
const LATE_AFTER_SEC = 10 * 60;
const WAITING_WINDOW_MS = 12 * 60 * 60_000;
const REPLY_SAMPLE_WINDOW_MS = 6 * 60 * 60_000;
const MAX_EVENTS = 400;
const MAX_CONVERSATIONS_PER_AGENT = 40;

/** The lines, in the order the screen stacks them. */
const LINES: LiveLine[] = [
  { key: "birdie_sa", label: "بيردي الرسمي", brand: "birdie", kind: "cloud" },
  { key: "birdie_respond", label: "بيردي ريسبوند", brand: "birdie", kind: "evolution" },
  { key: "birdie_support_2", label: "الدعم الفني", brand: "birdie", kind: "evolution" },
  { key: "melsya_sa", label: "ميلسا الرسمي", brand: "melsya", kind: "cloud" },
  { key: "melsya_2", label: "ميلسا", brand: "melsya", kind: "evolution" },
  { key: "mismon", label: "مس مون", brand: "mismon", kind: "evolution" },
  { key: "iboria", label: "إيبوريا", brand: "iboria", kind: "evolution" },
];
/** Shown even on a quiet day; the rest appear once they carry a message. */
const ALWAYS_SHOWN = new Set(["birdie_sa", "birdie_respond", "birdie_support_2", "melsya_2", "mismon", "iboria"]);
const LINE_BY_KEY = new Map(LINES.map((l) => [l.key, l]));

const TEAM_INFO: Readonly<Record<string, { name: string; color: string; order: number }>> = {
  call_center: { name: "الكول سنتر", color: "#3DA5FF", order: 1 },
  birdie_support: { name: "دعم بيردي", color: "#22D3C5", order: 2 },
  moderation: { name: "المراجعة", color: "#B76BF0", order: 3 },
  campaign_monitor: { name: "متابعة الحملات", color: "#FF7AA8", order: 4 },
};
const OTHER_TEAM = { id: "other", name: "فرق تانية", color: "#9AD15B", order: 9 };
/** Teams whose active agents are always on the screen, busy or not. */
const ROSTER_TEAMS = new Set(["call_center", "birdie_support"]);

/* ----------------------------------- state ------------------------------------- */

type OwnerInfo = { owner: string | null; ownerName: string | null; source: LiveSource | null; at: number };
type Waiting = { phone: string; line: string; brand: string; source: LiveSource | null; tail: string };
type AgentRow = { username: string; display_name: string | null; team: string | null; role: string | null; status: string | null; brand: string | null };
type Stamped = LiveEvent & { seq: number };

type State = {
  boot: string;
  salt: string;
  seq: number;
  events: Stamped[];
  seen: Map<string, number>;
  lastAt: number | null;
  fetchedAt: number;
  inflight: Promise<void> | null;
  owners: Map<string, OwnerInfo>;
  waitingUnowned: Map<string, Waiting>;
  waitingCheckedAt: number;
  snapshot: LiveSnapshot | null;
  snapshotAt: number;
  snapInflight: Promise<void> | null;
  agents: { rows: AgentRow[]; at: number } | null;
  gate: Map<string, number>;
};

// On globalThis: Next bundles a module once per route, and two copies of this cache would
// mean two pollers.
const holder = globalThis as unknown as { __liveDashboard?: State };
function state(): State {
  if (!holder.__liveDashboard) {
    holder.__liveDashboard = {
      boot: randomBytes(4).toString("hex"),
      salt: randomBytes(16).toString("hex"),
      seq: 0,
      events: [],
      seen: new Map(),
      lastAt: null,
      fetchedAt: 0,
      inflight: null,
      owners: new Map(),
      waitingUnowned: new Map(),
      waitingCheckedAt: 0,
      snapshot: null,
      snapshotAt: 0,
      snapInflight: null,
      agents: null,
      gate: new Map(),
    };
  }
  return holder.__liveDashboard;
}

function db(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/* ---------------------------------- helpers ------------------------------------ */

const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

function customerKey(st: State, phone: string): string {
  return createHash("sha256").update(st.salt).update(phone).digest("base64url").slice(0, 12);
}

/** Group chats are stored like customers; their ids are longer than any phone number. */
function isGroup(phone: string, jidKind: unknown): boolean {
  if (lower(jidKind) === "group") return true;
  return phone.includes("@g.us") || digits(phone).length > 15;
}

function brandOf(instance: unknown, payloadBrand?: unknown): string {
  const line = LINE_BY_KEY.get(lower(instance));
  if (line) return line.brand;
  const b = lower(payloadBrand);
  return b === "birdie" || b === "melsya" || b === "mismon" || b === "iboria" ? b : "other";
}

function normSource(v: unknown): LiveSource | null {
  const s = lower(v);
  return s === "facebook" || s === "instagram" || s === "snapchat" ? s : null;
}

/* ------------------------------------ gate ------------------------------------- */

/**
 * The Agents page's gate, remembered for a minute per session. Returns a response to send
 * when the caller is refused, or null when they may continue.
 */
export async function liveGate(request: NextRequest): Promise<NextResponse | null> {
  const st = state();
  const token = request.cookies.get(SESSION_COOKIE)?.value || "";
  const now = Date.now();
  if (token && (st.gate.get(token) || 0) > now) return null;
  const auth = await requireTeamManager(request);
  if ("response" in auth) return auth.response;
  if (token) {
    if (st.gate.size > 200) st.gate.clear();
    st.gate.set(token, now + GATE_TTL_MS);
  }
  return null;
}

/* ------------------------------- customer owners -------------------------------- */

async function lookupOwners(client: SupabaseClient, phones: string[], force = false): Promise<void> {
  const st = state();
  const now = Date.now();
  const need = [...new Set(phones)].filter((p) => {
    if (force) return true;
    const known = st.owners.get(p);
    return !known || now - known.at > OWNER_TTL_MS;
  });
  if (!need.length) return;
  const { data, error } = await selectInChunks<{
    customer_phone: string;
    owner_username: string | null;
    owner_name: string | null;
    source_platform: string | null;
  }>(need, (chunk) =>
    client
      .from("customer_owners")
      .select("customer_phone, owner_username, owner_name, source_platform")
      .in("customer_phone", chunk) as unknown as PromiseLike<{
      data: { customer_phone: string; owner_username: string | null; owner_name: string | null; source_platform: string | null }[] | null;
      error: { message: string } | null;
    }>,
  );
  // A failed lookup keeps what we knew; the next poll asks again.
  if (error) {
    console.error("[live-dashboard] owner lookup failed:", error.message);
    return;
  }
  const found = new Map(data.map((r) => [r.customer_phone, r]));
  for (const phone of need) {
    const row = found.get(phone);
    st.owners.set(phone, {
      owner: row?.owner_username ? lower(row.owner_username) : null,
      ownerName: row?.owner_name || null,
      source: normSource(row?.source_platform),
      at: now,
    });
  }
  if (st.owners.size > 5000) {
    for (const [phone, info] of st.owners) if (now - info.at > 6 * 60 * 60_000) st.owners.delete(phone);
  }
}

/* ----------------------------------- events ------------------------------------- */

type MessageRow = {
  id: string;
  direction: string | null;
  customer_phone: string | null;
  created_at: string;
  instance: string | null;
  jid_kind: string | null;
  pbrand: string | null;
};

function push(st: State, event: LiveEvent) {
  st.seq += 1;
  st.events.push({ ...event, seq: st.seq });
}

async function refreshEvents(client: SupabaseClient): Promise<void> {
  const st = state();
  const now = Date.now();
  if (now - st.fetchedAt < POLL_MS) return;
  st.fetchedAt = now;

  const since = st.lastAt === null ? now - HISTORY_MS : Math.max(now - HISTORY_MS, st.lastAt - OVERLAP_MS);
  const { data, error } = await client
    .from("whatsapp_messages")
    .select("id, direction, customer_phone, created_at, instance:raw_payload->>instance, jid_kind:raw_payload->>jid_kind, pbrand:raw_payload->>brand")
    .gte("created_at", new Date(since).toISOString())
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) {
    console.error("[live-dashboard] message poll failed:", error.message);
    return;
  }
  const rows = ((data || []) as unknown as MessageRow[]).filter(
    (r) => r.id && r.customer_phone && !st.seen.has(r.id) && !isGroup(r.customer_phone, r.jid_kind),
  );
  await lookupOwners(client, rows.map((r) => r.customer_phone as string));

  for (const r of rows) {
    const phone = r.customer_phone as string;
    const at = Date.parse(r.created_at);
    const owner = st.owners.get(phone);
    const key = customerKey(st, phone);
    const kind = lower(r.direction) === "inbound" ? "in" : "out";
    const line = lower(r.instance);
    const event: LiveEvent = {
      id: r.id,
      at: new Date(at).toISOString(),
      kind,
      line,
      brand: brandOf(line, r.pbrand),
      customer: key,
      tail: digits(phone).slice(-3),
      owner: owner?.owner ?? null,
      source: owner?.source ?? null,
    };
    push(st, event);
    st.seen.set(r.id, at);
    if (st.lastAt === null || at > st.lastAt) st.lastAt = at;
    if (kind === "in" && !event.owner) {
      st.waitingUnowned.set(key, { phone, line, brand: event.brand, source: event.source, tail: event.tail });
    } else {
      st.waitingUnowned.delete(key);
    }
  }
  if (st.lastAt === null) st.lastAt = now;

  // A waiting customer who just got an agent: the moment the screen flies them over.
  if (st.waitingUnowned.size && now - st.waitingCheckedAt >= WAITING_RECHECK_MS) {
    st.waitingCheckedAt = now;
    const waiting = [...st.waitingUnowned.entries()];
    await lookupOwners(client, waiting.map(([, w]) => w.phone), true);
    for (const [key, w] of waiting) {
      const owner = st.owners.get(w.phone)?.owner;
      if (!owner) continue;
      st.waitingUnowned.delete(key);
      push(st, {
        id: `assign:${key}:${now}`,
        at: new Date(now).toISOString(),
        kind: "assign",
        line: w.line,
        brand: w.brand,
        customer: key,
        tail: w.tail,
        owner,
        source: w.source,
      });
    }
  }

  const cutoff = now - KEEP_MS;
  st.events = st.events.filter((e) => Date.parse(e.at) >= cutoff);
  for (const [id, at] of st.seen) if (at < cutoff) st.seen.delete(id);
  if (st.waitingUnowned.size > 500) st.waitingUnowned.clear();
}

/* ---------------------------------- snapshot ------------------------------------ */

async function agentRows(client: SupabaseClient): Promise<AgentRow[]> {
  const st = state();
  if (st.agents && Date.now() - st.agents.at < AGENTS_TTL_MS) return st.agents.rows;
  const { data, error } = await client.from("call_center_agents").select("username, display_name, team, role, status, brand");
  if (error) {
    console.error("[live-dashboard] agents lookup failed:", error.message);
    return st.agents?.rows || [];
  }
  const rows = ((data || []) as AgentRow[]).map((r) => ({ ...r, username: lower(r.username) }));
  st.agents = { rows, at: Date.now() };
  return rows;
}

type DayRow = { customer_phone: string | null; direction: string | null; created_at: string; instance: string | null; jid_kind: string | null };

async function buildSnapshot(client: SupabaseClient): Promise<void> {
  const st = state();
  const now = Date.now();
  const { data, error } = await selectAllPages<DayRow>(
    (from, to) =>
      client
        .from("whatsapp_messages")
        .select("customer_phone, direction, created_at, instance:raw_payload->>instance, jid_kind:raw_payload->>jid_kind")
        .gte("created_at", new Date(now - 24 * 60 * 60_000).toISOString())
        .order("created_at", { ascending: true })
        .range(from, to) as unknown as PromiseLike<{ data: DayRow[] | null; error: { message: string } | null }>,
    1000,
    20,
  );
  if (error) {
    console.error("[live-dashboard] snapshot query failed:", error.message);
    return;
  }
  const rows = data.filter((r) => r.customer_phone && !isGroup(r.customer_phone, r.jid_kind));
  const byCustomer = new Map<string, DayRow[]>();
  for (const r of rows) {
    const list = byCustomer.get(r.customer_phone as string) || [];
    list.push(r);
    byCustomer.set(r.customer_phone as string, list);
  }
  await lookupOwners(client, [...byCustomer.keys()]);
  const agents = await agentRows(client);
  const agentByName = new Map(agents.map((a) => [a.username, a]));

  // Per customer: are they waiting, since when, and how long did our first replies take.
  const perMinuteIn = new Array(20).fill(0);
  const perMinuteOut = new Array(20).fill(0);
  let in5 = 0;
  let out5 = 0;
  const brandDay: Record<string, number> = {};
  const sourceDay: Record<string, number> = {};
  const replySamples: number[] = [];
  const conversationsByOwner = new Map<string, LiveConversation[]>();
  const openByOwner = new Map<string, number>();
  const ownerNames = new Map<string, string>();
  let waiting = 0;
  let unassignedWaiting = 0;
  let lateNow = 0;
  let oldestWaitSec: number | null = null;
  const linesSeen = new Set<string>();
  const unassigned: LiveConversation[] = [];

  for (const [phone, list] of byCustomer) {
    const info = st.owners.get(phone);
    let waitStart: number | null = null;
    let wroteToday = false;
    let lastLine = "";
    for (const m of list) {
      const t = Date.parse(m.created_at);
      const inbound = lower(m.direction) === "inbound";
      const line = lower(m.instance);
      if (line) {
        lastLine = line;
        linesSeen.add(line);
      }
      const age = now - t;
      if (age < 20 * 60_000) {
        const bucket = 19 - Math.floor(age / 60_000);
        if (bucket >= 0) (inbound ? perMinuteIn : perMinuteOut)[bucket] += 1;
      }
      if (age < 5 * 60_000) {
        if (inbound) in5 += 1;
        else out5 += 1;
      }
      if (inbound) {
        wroteToday = true;
        const brand = brandOf(line);
        brandDay[brand] = (brandDay[brand] || 0) + 1;
        if (waitStart === null) waitStart = t;
      } else if (waitStart !== null) {
        if (now - waitStart <= REPLY_SAMPLE_WINDOW_MS) replySamples.push((t - waitStart) / 1000);
        waitStart = null;
      }
    }
    if (wroteToday && info?.source) sourceDay[info.source] = (sourceDay[info.source] || 0) + 1;

    const isWaiting = waitStart !== null && now - waitStart <= WAITING_WINDOW_MS;
    const waitingSec = isWaiting ? Math.round((now - (waitStart as number)) / 1000) : null;
    if (isWaiting) {
      waiting += 1;
      if (!info?.owner) {
        unassignedWaiting += 1;
        unassigned.push({
          customer: customerKey(st, phone),
          tail: digits(phone).slice(-3),
          line: lastLine,
          brand: brandOf(lastLine),
          source: info?.source ?? null,
          waitingSec,
        });
      }
      if ((waitingSec as number) >= LATE_AFTER_SEC) lateNow += 1;
      if (oldestWaitSec === null || (waitingSec as number) > oldestWaitSec) oldestWaitSec = waitingSec;
    }
    if (info?.owner) {
      openByOwner.set(info.owner, (openByOwner.get(info.owner) || 0) + 1);
      if (info.ownerName) ownerNames.set(info.owner, info.ownerName);
      const list2 = conversationsByOwner.get(info.owner) || [];
      list2.push({
        customer: customerKey(st, phone),
        tail: digits(phone).slice(-3),
        line: lastLine,
        brand: brandOf(lastLine),
        source: info.source,
        waitingSec,
      });
      conversationsByOwner.set(info.owner, list2);
    }
  }

  // Teams: everyone active on the two customer-facing teams, plus anybody else who owns a
  // customer active in the last day (grouped by their own team, or "other teams").
  const teamAgents = new Map<string, LiveAgent[]>();
  const placed = new Set<string>();
  const place = (username: string) => {
    if (placed.has(username)) return;
    placed.add(username);
    const row = agentByName.get(username);
    const teamId = row?.team && TEAM_INFO[row.team] ? row.team : OTHER_TEAM.id;
    const convs = (conversationsByOwner.get(username) || []).sort(
      (a, b) => (b.waitingSec ?? -1) - (a.waitingSec ?? -1),
    );
    const agent: LiveAgent = {
      username,
      name: row?.display_name || ownerNames.get(username) || username,
      open: openByOwner.get(username) || 0,
      waiting: convs.filter((c) => c.waitingSec !== null).length,
      conversations: convs.slice(0, MAX_CONVERSATIONS_PER_AGENT),
    };
    const list = teamAgents.get(teamId) || [];
    list.push(agent);
    teamAgents.set(teamId, list);
  };
  for (const a of agents) {
    // The Odoo-only service login has no brand; it is not a person answering customers.
    if (a.role === "agent" && a.status === "active" && a.team && ROSTER_TEAMS.has(a.team) && a.brand) place(a.username);
  }
  for (const owner of openByOwner.keys()) place(owner);

  const teams: LiveTeam[] = [...teamAgents.entries()]
    .map(([id, list]) => {
      const info = TEAM_INFO[id] || OTHER_TEAM;
      return {
        id,
        name: info.name,
        color: info.color,
        agents: list.sort((a, b) => b.open - a.open || a.name.localeCompare(b.name, "ar")),
        order: info.order,
      };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...team }) => {
      void _order;
      return team;
    });

  const lines: LiveLine[] = [
    ...LINES.filter((l) => ALWAYS_SHOWN.has(l.key) || linesSeen.has(l.key)),
    ...[...linesSeen]
      .filter((key) => !LINE_BY_KEY.has(key))
      .map((key) => ({ key, label: key, brand: "other", kind: "evolution" as const })),
  ];

  const kpis: LiveKpis = {
    inPerMin: Math.round((in5 / 5) * 10) / 10,
    outPerMin: Math.round((out5 / 5) * 10) / 10,
    waiting,
    oldestWaitSec,
    unassignedWaiting,
    lateNow,
    lateAfterSec: LATE_AFTER_SEC,
    avgFirstReplySec: replySamples.length
      ? Math.round(replySamples.reduce((s, v) => s + v, 0) / replySamples.length)
      : null,
    perMinuteIn,
    perMinuteOut,
    brandDay,
    sourceDay,
  };

  unassigned.sort((a, b) => (b.waitingSec ?? 0) - (a.waitingSec ?? 0));
  st.snapshot = { at: new Date(now).toISOString(), lines, teams, kpis, unassigned: unassigned.slice(0, 60) };
  st.snapshotAt = now;
}

/* ------------------------------------ feed -------------------------------------- */

function parseCursor(st: State, cursor: string | null): number | null {
  if (!cursor) return null;
  const [boot, seq] = cursor.split(":");
  if (boot !== st.boot) return null; // the server restarted: start over from history
  const n = Number(seq);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export async function liveFeed(opts: { cursor: string | null; snapshot: boolean }): Promise<LiveResponse> {
  const st = state();
  const client = db();
  if (!client) throw new Error("Supabase is not configured");

  if (!st.inflight) {
    st.inflight = refreshEvents(client).finally(() => {
      st.inflight = null;
    });
  }
  await st.inflight;

  const wantSnapshot = opts.snapshot || !st.snapshot;
  if (wantSnapshot && Date.now() - st.snapshotAt >= SNAPSHOT_MS) {
    if (!st.snapInflight) {
      st.snapInflight = buildSnapshot(client).finally(() => {
        st.snapInflight = null;
      });
    }
    await st.snapInflight;
  }

  const after = parseCursor(st, opts.cursor);
  const fresh = after === null ? st.events : st.events.filter((e) => e.seq > after);
  const events = fresh.slice(-MAX_EVENTS).map(({ seq: _seq, ...e }) => {
    void _seq;
    return e;
  });
  const last = st.events.length ? st.events[st.events.length - 1].seq : 0;

  return {
    ok: true,
    serverTime: new Date().toISOString(),
    cursor: `${st.boot}:${last}`,
    events,
    ...(wantSnapshot && st.snapshot ? { snapshot: st.snapshot } : {}),
  };
}
