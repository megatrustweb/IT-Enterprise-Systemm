/**
 * What each WhatsApp campaign actually did, for the Campaigns page.
 *
 * The campaign row only keeps three running counters (sent / failed / skipped), and they
 * hide most of the story:
 *  - "skipped" mixes the cold numbers filtered out at creation (never stored as recipients)
 *    with the ones skipped at send time, so the old page showed "420/0" for a campaign that
 *    never sent anything;
 *  - "sent" only means Meta accepted the message. Whether it arrived, was read, or got an
 *    answer lives in whatsapp_messages (status + inbound rows), not on the campaign;
 *  - "failed" has no reason attached. On 13 Nov Meta paused the carousel template mid-way
 *    and 2,381 sends failed over the next 20 hours while the page said "done".
 *
 * Everything here is READ-ONLY. Results are cached per campaign on globalThis (Next bundles
 * a module once per route) and recomputed when the campaign row changes, so the page can
 * poll without touching the database for finished campaigns.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { selectAllPages, selectInChunks } from "@/lib/supabase-chunk";

export type CampaignKind = "text" | "template" | "carousel";
export type DeliveryState = "sent" | "delivered" | "read" | "failed";

export type CampaignErrorRow = {
  /** "before": refused on our side or by Meta at send time. "after": Meta took it, then did not deliver. */
  stage: "before" | "after";
  /** A stable key the page translates (template_paused, not_opted_in, meta_131049, ...); "other" when unknown. */
  key: string;
  /** The original reason, trimmed, with long digit runs masked. Shown only for "other". */
  raw: string;
  count: number;
  firstAt: string | null;
  lastAt: string | null;
};

export type CampaignHour = { at: string; sent: number; failed: number; skipped: number };

export type CampaignRecent = {
  key: string;
  /** Last 3 digits only: enough to recognise a customer, never the number. */
  tail: string;
  status: "sent" | "failed" | "skipped";
  delivery: DeliveryState | null;
  at: string;
  replied: boolean;
};

export type CampaignAlert = {
  kind: "template_paused" | "mostly_failed" | "stalled";
  at: string | null;
  count: number;
  template: string | null;
};

export type CampaignStats = {
  id: string;
  name: string;
  brand: string | null;
  status: string;
  createdBy: string | null;
  /** The creator's display name from call_center_agents, when there is one. */
  createdByName: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  kind: CampaignKind;
  templateName: string | null;
  /** Free-text campaigns: the spintax text as written. */
  message: string | null;
  carousel: { body: string[]; cards: Array<{ cap: string; hasImage: boolean }> } | null;
  /** Everybody the campaign was aimed at, including the cold numbers filtered out at creation. */
  audience: number;
  coldFiltered: number;
  counts: { pending: number; sent: number; failed: number; skipped: number };
  /** Where each accepted ("sent") message ended up. */
  delivery: { sent: number; delivered: number; read: number; failed: number; unknown: number };
  replied: number;
  replyWindowHours: number;
  startedAt: string | null;
  lastActivityAt: string | null;
  finishedAt: string | null;
  /** Sends attempted in the last 60 minutes. */
  lastHour: number;
  etaAt: string | null;
  hourly: CampaignHour[];
  bucketHours: number;
  errors: CampaignErrorRow[];
  recent: CampaignRecent[];
  alert: CampaignAlert | null;
  computedAt: string;
  /** Set when part of the picture could not be read; the page says so instead of showing zeros as fact. */
  partial: string | null;
};

export type CampaignStatsTotals = {
  running: number;
  sent: number;
  reached: number;
  read: number;
  replied: number;
};

export type CampaignStatsResponse = {
  ok: true;
  at: string;
  campaigns: CampaignStats[];
  totals: CampaignStatsTotals;
};

const LIST_LIMIT = 30;
const REPLY_WINDOW_H = 72;
const RECENT_N = 12;
const STALLED_AFTER_MS = 15 * 60_000;
const TTL_RUNNING_MS = 10_000;
const TTL_FRESH_MS = 10 * 60_000;
const TTL_OLD_MS = 6 * 60 * 60_000;

type CampaignRow = {
  id: string;
  name: string;
  brand: string | null;
  template: string | null;
  status: string;
  created_by: string | null;
  total: number | null;
  sent: number | null;
  failed: number | null;
  skipped: number | null;
  created_at: string | null;
  updated_at: string | null;
};

type RecipientRow = {
  id: string;
  phone: string;
  status: string;
  error: string | null;
  wa_message_id: string | null;
  sent_at: string | null;
};

type Entry = { key: string; at: number; ttl: number; stats: CampaignStats };
type Store = {
  cache: Map<string, Entry>;
  inflight: Map<string, Promise<CampaignStats>>;
  names: { at: number; map: Map<string, string> } | null;
};

const holder = globalThis as unknown as { __campaignStats?: Store };
const store: Store = (holder.__campaignStats ||= { cache: new Map(), inflight: new Map(), names: null });
const NAMES_TTL_MS = 10 * 60_000;

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function parseTemplate(raw: string | null): Pick<CampaignStats, "kind" | "templateName" | "message" | "carousel"> {
  const text = String(raw || "");
  if (!text.startsWith("@@TPL@@")) return { kind: "text", templateName: null, message: text || null, carousel: null };
  try {
    const p = JSON.parse(text.slice("@@TPL@@".length)) as {
      name?: string;
      carousel?: { body?: unknown[]; cards?: Array<{ id?: string; cap?: string }> };
    };
    const cards = Array.isArray(p.carousel?.cards) ? p.carousel!.cards! : null;
    return {
      kind: cards ? "carousel" : "template",
      templateName: p.name ? String(p.name) : null,
      message: null,
      carousel: cards
        ? {
            body: (Array.isArray(p.carousel?.body) ? p.carousel!.body! : []).map((v) => String(v ?? "")),
            // The media ids stay on the server; the page only needs to know a card has a picture.
            cards: cards.map((c) => ({ cap: String(c.cap || ""), hasImage: Boolean(c.id) })),
          }
        : null,
    };
  } catch {
    return { kind: "template", templateName: null, message: null, carousel: null };
  }
}

const maskDigits = (s: string) => s.replace(/\d{6,}/g, "…");

/** Our own send-time reasons, and Meta's, mapped to keys the page can explain in Arabic. */
function beforeKey(error: string | null, status: string): { key: string; raw: string } {
  const e = String(error || "").trim();
  const raw = maskDigits(e).slice(0, 160);
  if (!e) return { key: status === "skipped" ? "skipped_unknown" : "failed_unknown", raw };
  if (/is paused/i.test(e)) return { key: "template_paused", raw };
  if (/malformed/i.test(e)) return { key: "bad_number", raw };
  if (e === "reply_only_window_closed") return { key: "reply_only_window_closed", raw };
  if (e === "not_opted_in") return { key: "not_opted_in", raw };
  if (/131049|healthy ecosystem/i.test(e)) return { key: "meta_131049", raw };
  if (/131026|undeliverable/i.test(e)) return { key: "meta_131026", raw };
  if (/130472|experiment/i.test(e)) return { key: "meta_130472", raw };
  if (/130497|restricted from messaging users in this country/i.test(e)) return { key: "meta_130497", raw };
  if (/131047|re-engagement|24 hours/i.test(e)) return { key: "meta_131047", raw };
  if (/132001|template.*(does not exist|not found)/i.test(e)) return { key: "template_missing", raw };
  if (/disconnect|not connected|503|unstable|connection closed/i.test(e)) return { key: "line_down", raw };
  return { key: "other", raw };
}

function afterKey(failure: unknown): { key: string; raw: string } {
  let code = "";
  let title = "";
  if (failure && typeof failure === "object") {
    const f = failure as { code?: unknown; title?: unknown };
    code = String(f.code ?? "");
    title = String(f.title ?? "");
  } else if (typeof failure === "string") {
    title = failure;
  }
  const raw = maskDigits(`${code ? `${code} ` : ""}${title}`.trim()).slice(0, 160);
  if (code === "131049") return { key: "meta_131049", raw };
  if (code === "131026") return { key: "meta_131026", raw };
  if (code === "130472") return { key: "meta_130472", raw };
  if (code === "130497") return { key: "meta_130497", raw };
  if (code === "131047") return { key: "meta_131047", raw };
  if (!code && !title) return { key: "delivery_unknown", raw };
  return { key: "other", raw };
}

function addError(map: Map<string, CampaignErrorRow>, stage: "before" | "after", k: { key: string; raw: string }, at: string | null) {
  const id = `${stage}:${k.key}:${k.key === "other" ? k.raw : ""}`;
  const row = map.get(id) || { stage, key: k.key, raw: k.raw, count: 0, firstAt: null, lastAt: null };
  row.count += 1;
  if (at) {
    if (!row.firstAt || at < row.firstAt) row.firstAt = at;
    if (!row.lastAt || at > row.lastAt) row.lastAt = at;
  }
  map.set(id, row);
}

async function compute(supabase: SupabaseClient, c: CampaignRow): Promise<CampaignStats> {
  const now = Date.now();
  const problems: string[] = [];

  const rec = await selectAllPages<RecipientRow>(
    (from, to) =>
      supabase
        .from("whatsapp_campaign_recipients")
        .select("id, phone, status, error, wa_message_id, sent_at")
        .eq("campaign_id", c.id)
        .order("id", { ascending: true })
        .range(from, to),
    1000,
    200,
  );
  if (rec.error) problems.push("recipients");
  const rows = rec.data;

  const counts = { pending: 0, sent: 0, failed: 0, skipped: 0 };
  const errors = new Map<string, CampaignErrorRow>();
  let startedAt: string | null = null;
  let lastActivityAt: string | null = null;
  let lastHour = 0;
  for (const r of rows) {
    const st = r.status === "sent" || r.status === "failed" || r.status === "skipped" ? r.status : "pending";
    counts[st] += 1;
    if (st !== "pending" && r.sent_at) {
      if (!startedAt || r.sent_at < startedAt) startedAt = r.sent_at;
      if (!lastActivityAt || r.sent_at > lastActivityAt) lastActivityAt = r.sent_at;
      if (now - Date.parse(r.sent_at) <= 3_600_000) lastHour += 1;
    }
    if (st === "failed" || st === "skipped") addError(errors, "before", beforeKey(r.error, st), r.sent_at);
  }

  // Where each accepted message ended up (the inbound/status webhooks keep this current).
  const sentRows = rows.filter((r) => r.status === "sent");
  const ids = sentRows.map((r) => r.wa_message_id).filter((v): v is string => Boolean(v));
  const stateById = new Map<string, { status: string; failure: unknown }>();
  if (ids.length) {
    // Meta message ids are ~60 characters each, so 40 per request keeps the URL well under the
    // ~3,100-character proxy limit that supabase-chunk.ts documents (120 phones fit; 120 ids do not).
    const msg = await selectInChunks<{ wa_message_id: string; status: string | null; failure: unknown }>(
      ids,
      (chunk) =>
        supabase.from("whatsapp_messages").select("wa_message_id, status, failure:raw_payload->failure").in("wa_message_id", chunk),
      40,
    );
    if (msg.error) problems.push("delivery");
    for (const m of msg.data) stateById.set(m.wa_message_id, { status: String(m.status || ""), failure: m.failure });
  }
  const delivery = { sent: 0, delivered: 0, read: 0, failed: 0, unknown: 0 };
  const deliveryOf = new Map<string, DeliveryState | null>();
  for (const r of sentRows) {
    const s = r.wa_message_id ? stateById.get(r.wa_message_id) : undefined;
    let d: DeliveryState | null = null;
    if (s?.status === "read" || s?.status === "played") d = "read";
    else if (s?.status === "delivered") d = "delivered";
    else if (s?.status === "failed") d = "failed";
    else if (s?.status === "sent" || s?.status === "server_ack" || s?.status === "pending") d = "sent";
    if (d) delivery[d] += 1;
    else delivery.unknown += 1;
    deliveryOf.set(r.id, d);
    if (d === "failed") addError(errors, "after", afterKey(s?.failure), r.sent_at);
  }

  // Replies: the customer wrote back within 72 h of their campaign message.
  const repliedIds = new Set<string>();
  if (sentRows.length) {
    const firstSent = sentRows.reduce<string | null>((m, r) => (r.sent_at && (!m || r.sent_at < m) ? r.sent_at : m), null);
    const lastSent = sentRows.reduce<string | null>((m, r) => (r.sent_at && (!m || r.sent_at > m) ? r.sent_at : m), null);
    if (firstSent && lastSent) {
      const until = new Date(Math.min(now, Date.parse(lastSent) + REPLY_WINDOW_H * 3_600_000)).toISOString();
      const phones = Array.from(new Set(sentRows.map((r) => r.phone)));
      const inboundByPhone = new Map<string, number[]>();
      let failedRead = false;
      for (let i = 0; i < phones.length && !failedRead; i += 120) {
        const chunk = phones.slice(i, i + 120);
        const page = await selectAllPages<{ customer_phone: string; created_at: string }>(
          (from, to) =>
            supabase
              .from("whatsapp_messages")
              .select("customer_phone, created_at")
              .eq("direction", "inbound")
              .gte("created_at", firstSent)
              .lte("created_at", until)
              .in("customer_phone", chunk)
              .order("created_at", { ascending: true })
              .range(from, to),
          1000,
          20,
        );
        if (page.error) failedRead = true;
        for (const m of page.data) {
          const list = inboundByPhone.get(m.customer_phone) || [];
          list.push(Date.parse(m.created_at));
          inboundByPhone.set(m.customer_phone, list);
        }
      }
      if (failedRead) problems.push("replies");
      for (const r of sentRows) {
        if (!r.sent_at) continue;
        const t0 = Date.parse(r.sent_at);
        const t1 = t0 + REPLY_WINDOW_H * 3_600_000;
        if ((inboundByPhone.get(r.phone) || []).some((t) => t > t0 && t <= t1)) repliedIds.add(r.id);
      }
    }
  }

  // Hour by hour (wider buckets for long campaigns, so the chart stays readable).
  let bucketHours = 1;
  let hourly: CampaignHour[] = [];
  if (startedAt && lastActivityAt) {
    const spanH = (Date.parse(lastActivityAt) - Date.parse(startedAt)) / 3_600_000;
    bucketHours = spanH <= 96 ? 1 : spanH <= 288 ? 3 : spanH <= 576 ? 6 : 24;
    const size = bucketHours * 3_600_000;
    const start = Math.floor(Date.parse(startedAt) / 3_600_000) * 3_600_000;
    const end = c.status === "running" ? Math.max(Date.parse(lastActivityAt), now) : Date.parse(lastActivityAt);
    const n = Math.max(1, Math.floor((end - start) / size) + 1);
    hourly = Array.from({ length: Math.min(n, 400) }, (_, i) => ({
      at: new Date(start + i * size).toISOString(),
      sent: 0,
      failed: 0,
      skipped: 0,
    }));
    for (const r of rows) {
      if (!r.sent_at || (r.status !== "sent" && r.status !== "failed" && r.status !== "skipped")) continue;
      const i = Math.floor((Date.parse(r.sent_at) - start) / size);
      if (i >= 0 && i < hourly.length) hourly[i][r.status as "sent" | "failed" | "skipped"] += 1;
    }
  }

  const recent: CampaignRecent[] = rows
    .filter((r) => r.status !== "pending" && r.sent_at)
    .sort((a, b) => (a.sent_at! < b.sent_at! ? 1 : -1))
    .slice(0, RECENT_N)
    .map((r) => ({
      key: r.id,
      tail: String(r.phone || "").replace(/\D/g, "").slice(-3),
      status: r.status as "sent" | "failed" | "skipped",
      delivery: r.status === "sent" ? deliveryOf.get(r.id) ?? null : null,
      at: r.sent_at!,
      replied: repliedIds.has(r.id),
    }));

  // The cold numbers filtered out at creation are counted on the row but never stored.
  const coldFiltered = Math.max(0, Number(c.skipped || 0) - counts.skipped);
  const audience = rows.length + coldFiltered;

  const errorList = Array.from(errors.values()).sort((a, b) => b.count - a.count);
  const paused = errorList.find((e) => e.key === "template_paused");
  const parsed = parseTemplate(c.template);
  const attempted = counts.sent + counts.failed;
  let alert: CampaignAlert | null = null;
  if (paused && paused.count >= 5) {
    alert = { kind: "template_paused", at: paused.firstAt, count: paused.count, template: parsed.templateName };
  } else if (attempted >= 20 && (counts.failed + delivery.failed) / attempted > 0.5) {
    alert = { kind: "mostly_failed", at: null, count: counts.failed + delivery.failed, template: parsed.templateName };
  } else if (
    c.status === "running" &&
    counts.pending > 0 &&
    now - Date.parse(lastActivityAt || c.created_at || new Date(now).toISOString()) > STALLED_AFTER_MS
  ) {
    alert = { kind: "stalled", at: lastActivityAt, count: counts.pending, template: parsed.templateName };
  }

  const etaAt =
    c.status === "running" && counts.pending > 0 && lastHour > 0
      ? new Date(now + (counts.pending / lastHour) * 3_600_000).toISOString()
      : null;

  return {
    id: c.id,
    name: c.name,
    brand: c.brand,
    status: c.status,
    createdBy: c.created_by,
    createdByName: null,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    ...parsed,
    audience,
    coldFiltered,
    counts,
    delivery,
    replied: repliedIds.size,
    replyWindowHours: REPLY_WINDOW_H,
    startedAt,
    lastActivityAt,
    finishedAt: c.status === "done" || c.status === "cancelled" ? c.updated_at : null,
    lastHour,
    etaAt,
    hourly,
    bucketHours,
    errors: errorList,
    recent,
    alert,
    computedAt: new Date(now).toISOString(),
    partial: problems.length ? problems.join(",") : null,
  };
}

function ttlFor(c: CampaignRow): number {
  if (c.status === "running") return TTL_RUNNING_MS;
  const last = Date.parse(c.updated_at || c.created_at || "") || 0;
  // Replies keep arriving for 72 h after the last send; after that the picture is settled.
  return Date.now() - last > (REPLY_WINDOW_H + 1) * 3_600_000 ? TTL_OLD_MS : TTL_FRESH_MS;
}

async function statsFor(supabase: SupabaseClient, c: CampaignRow): Promise<CampaignStats> {
  const key = `${c.status}|${c.updated_at}|${c.sent}|${c.failed}|${c.skipped}`;
  const hit = store.cache.get(c.id);
  if (hit && hit.key === key && Date.now() - hit.at < hit.ttl) return hit.stats;
  const running = store.inflight.get(c.id);
  if (running) return running;
  const job = compute(supabase, c)
    .then((stats) => {
      store.cache.set(c.id, { key, at: Date.now(), ttl: ttlFor(c), stats });
      return stats;
    })
    .finally(() => store.inflight.delete(c.id));
  store.inflight.set(c.id, job);
  return job;
}

export async function campaignStats(): Promise<CampaignStatsResponse> {
  const supabase = admin();
  if (!supabase) throw new Error("database not configured");
  const { data, error } = await supabase
    .from("whatsapp_campaigns")
    .select("id, name, brand, template, status, created_by, total, sent, failed, skipped, created_at, updated_at")
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(error.message);
  const list = (data || []) as CampaignRow[];

  // Two at a time: a first visit after a restart computes every campaign once.
  const out: CampaignStats[] = new Array(list.length);
  let next = 0;
  await Promise.all(
    [0, 1].map(async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await statsFor(supabase, list[i]);
      }
    }),
  );

  // Who launched each campaign, by name (one small lookup, kept for 10 minutes).
  const creators = Array.from(new Set(out.map((s) => String(s.createdBy || "").toLowerCase()).filter(Boolean)));
  const known = store.names && Date.now() - store.names.at < NAMES_TTL_MS ? store.names.map : null;
  let names = known;
  if (!names || creators.some((u) => !names!.has(u))) {
    names = new Map(known || []);
    if (creators.length) {
      const { data: agents } = await supabase.from("call_center_agents").select("username, display_name").in("username", creators);
      for (const a of (agents || []) as Array<{ username: string; display_name: string | null }>) {
        if (a.display_name) names.set(String(a.username).toLowerCase(), a.display_name);
      }
      for (const u of creators) if (!names.has(u)) names.set(u, "");
    }
    store.names = { at: Date.now(), map: names };
  }
  const withNames = out.map((s) => ({ ...s, createdByName: names!.get(String(s.createdBy || "").toLowerCase()) || null }));

  const totals: CampaignStatsTotals = { running: 0, sent: 0, reached: 0, read: 0, replied: 0 };
  for (const s of withNames) {
    if (s.status === "running") totals.running += 1;
    totals.sent += s.counts.sent;
    totals.reached += s.delivery.delivered + s.delivery.read;
    totals.read += s.delivery.read;
    totals.replied += s.replied;
  }
  return { ok: true, at: new Date().toISOString(), campaigns: withNames, totals };
}

/** Drop one campaign's cached picture (after a pause/resume/cancel). */
export function forgetCampaignStats(id: string) {
  store.cache.delete(id);
}
