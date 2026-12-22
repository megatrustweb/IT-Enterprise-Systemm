import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { selectInChunks, selectAllPages } from "@/lib/supabase-chunk";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, canReadSupport } from "@/lib/session";
import { SUPPORT_INSTANCE, SUPPORT_TEAM } from "@/lib/whatsapp-support";
import { locksEnabled } from "@/lib/whatsapp-locks-db";
import { realBrandForInstance, type NumberTag } from "@/lib/whatsapp-number-tags";
import { moderationLines } from "@/lib/whatsapp-evolution-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Short-lived caches for answers that are the same for every caller.
 *
 * Every open inbox polls this route every 12 s, and each poll used to re-read the
 * whole lock table and the team rosters: the same answer for everyone, fetched
 * dozens of times a minute (2026-11-19: ~40 polls/min, and two of every three
 * database calls on the agent path were these two lookups).
 *
 * A few seconds of staleness is invisible here. The lock badge in the list is a
 * live courtesy; the lock itself is enforced in the database by the send path. A
 * roster changes when a manager edits an agent, and a minute is fine for that.
 * Per process on purpose: nothing here has to agree across workers.
 */
type LockRow = { customer_phone?: string; locked_by?: string; locked_by_name?: string | null; heartbeat_at?: string };
const LOCKS_TTL_MS = 5_000;
const ROSTER_TTL_MS = 60_000;
let locksCache: { at: number; rows: LockRow[] } | null = null;
const rosterCache = new Map<string, { at: number; usernames: string[] }>();

/** Locks with a heartbeat in the last 45 s, shared for 5 s. Errors are not cached. */
async function freshLocks(supabase: SupabaseClient): Promise<LockRow[]> {
  const now = Date.now();
  if (locksCache && now - locksCache.at < LOCKS_TTL_MS) return locksCache.rows;
  const fresh = new Date(now - 45 * 1000).toISOString();
  const { data, error } = await supabase
    .from("whatsapp_conversation_locks")
    .select("customer_phone, locked_by, locked_by_name, heartbeat_at")
    .gt("heartbeat_at", fresh);
  // As before: locks are a convenience, never a reason to fail the inbox.
  if (error) return [];
  const rows = (data || []) as LockRow[];
  locksCache = { at: now, rows };
  return rows;
}

/**
 * Lower-cased usernames of one team, shared for 60 s. Mapped exactly as the
 * inline queries did (no filtering), so every caller's behaviour is unchanged.
 * On an error the last good answer is kept rather than an empty roster.
 */
async function rosterUsernames(supabase: SupabaseClient, team: string): Promise<string[]> {
  const hit = rosterCache.get(team);
  if (hit && Date.now() - hit.at < ROSTER_TTL_MS) return hit.usernames;
  const { data, error } = await supabase.from("call_center_agents").select("username").eq("team", team);
  if (error) return hit?.usernames ?? [];
  const usernames = (data || []).map((a) => String((a as { username?: string }).username || "").toLowerCase());
  rosterCache.set(team, { at: Date.now(), usernames });
  return usernames;
}

export type InboxConversation = {
  phone: string;
  customer_name: string | null;
  last_message: string;
  last_message_at: string | null;
  unread_count: number;
  status: string;
  owner_username: string | null;
  owner_name: string | null;
  line_brand: string | null;
  instance: string | null;
  /** WhatsApp group chat — shown in the Groups tab, not the individual chats. */
  is_group: boolean;
  /** Live viewer, if another agent currently has this conversation open. */
  locked_by: string | null;
  locked_by_name: string | null;
  /** Agent flagged this customer as a hot lead → pinned to the top of the list. */
  hot_lead: boolean;
  /** Name of the campaign this customer replied from (badge), or null. */
  source_campaign: string | null;
  /** Social platform the lead came from (facebook/instagram/…), for the logo badge. */
  source_platform: string | null;
  /** Raw CTWA ad referral (headline, source url, thumbnail) shown in the contact panel. */
  source_referral: Record<string, unknown> | null;
  /** What the customer said: interested / not_interested / tech_support / cold. */
  lead_status: string | null;
  /** The agent's one-line note beside that verdict. */
  lead_note: string | null;
  /** Who recorded it, and when — so a manager reading the list knows whose call it was. */
  lead_status_by: string | null;
  lead_status_at: string | null;
  /** When this customer first reached us — how old the lead is, shown in the list
   *  so an agent can tell a lead from today from one that has been waiting a week. */
  first_contact_at: string | null;
  /** Set only when the lead was marked as purchased. */
  purchase_product: string | null;
  purchase_price: number | null;
  purchase_at: string | null;
  /** Set only while this chat is a PENDING handoff to Technical Support: who
   *  owned it right before the handoff, and when — so the UI can mark it
   *  "needs to go back" and gate the Resolved button on it. Both go back to
   *  null the moment resolveSupportCase() hands the chat back. See
   *  /lib/support-handoff.ts. */
  previous_owner_username: string | null;
  previous_owner_name: string | null;
  handed_off_at: string | null;
  /** Support view only: true when this contact already belongs to a SALES (non
   *  -support) owner — i.e. a known, existing customer who happened to also
   *  message the support line, not a stranger. Always false outside the
   *  support workspace. */
  owner_is_sales_customer: boolean;
};

const empty = () => NextResponse.json({ ok: true, conversations: [], count: 0 });

/**
 * GET /api/whatsapp/inbox
 * Query: agent=<username>  all=1  team=<call_center|moderation|birdie_support>  search=  limit=
 *
 * Isolation, in order:
 *   1) The support line (instance "birdie") is returned ONLY to the support team,
 *      and is excluded from every other view — including the call-center manager's.
 *   2) A signed session, when present, overrides the caller-supplied agent/all
 *      parameters, so a non-manager cannot widen their own scope with ?all=1.
 *   3) Otherwise the legacy ownership/team filters apply unchanged.
 */
/**
 * What the inbox actually puts on the wire, and what it leaves behind.
 *
 * This list is polled every 12 seconds by every open browser, and it had grown
 * to 857 KB a call — about 4 MB a minute per agent. Measured, the weight was not
 * the conversations at all:
 *
 *   source_referral   55%   the whole Click-to-WhatsApp ad blob, per customer
 *   last_message      12%   full message bodies, for a two-line preview
 *
 * The referral object is read in ONE place in the UI — the panel on the open
 * conversation — and that panel shows six fields. Everything else in it is image
 * URLs, video URLs, thumbnails and ids that nothing renders. So the shape is
 * trimmed to what is displayed rather than dropped: the panel keeps working and
 * the bulk stops travelling.
 */
const REFERRAL_KEYS = ["headline", "body", "source_url", "source_type", "form_name", "campaign_name", "answers"];

function trimReferral(ref: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!ref || typeof ref !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const k of REFERRAL_KEYS) {
    const v = ref[k];
    if (v === undefined || v === null || v === "") continue;
    // Ad copy, cut to what a reference panel needs. Keeping the field but not the
    // whole marketing paragraph: after dropping the image and video URLs this was
    // still 35% of the payload, and it is read once, on one open conversation.
    if (typeof v === "string") {
      out[k] = v.length > 180 ? v.slice(0, 180) + "…" : v;
    } else if (k === "answers" && typeof v === "object") {
      const answers: Record<string, string> = {};
      for (const [ak, av] of Object.entries(v as Record<string, unknown>).slice(0, 8)) {
        const text = String(av ?? "");
        answers[ak.slice(0, 40)] = text.length > 120 ? text.slice(0, 120) + "…" : text;
      }
      if (Object.keys(answers).length) out[k] = answers;
    } else {
      out[k] = v;
    }
  }
  return Object.keys(out).length ? out : null;
}

/** The list shows two lines of it; the thread has the whole message. */
function previewOf(body: unknown): string {
  const text = String(body || "");
  return text.length > 160 ? text.slice(0, 160) + "…" : text;
}


export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const session = readSession(request);

    const team = String(params.get("team") || "").trim().toLowerCase();
    const search = String(params.get("search") || "").trim();
    const archived = params.get("archived") === "1";
    // Huda (the call-center manager) asked for groups left out of her inbox load
    // entirely, not just hidden in the UI — one flag rather than a second endpoint.
    const excludeGroups = params.get("excludeGroups") === "1";
    // 500 by default. It was 200, which was comfortable when an agent owned a
    // hundred-odd customers; after the respond.io migration the smallest book is
    // ~390 and the largest ~2,900, so 200 cut most agents off mid-list. 500 is
    // the ceiling the query is batched for, and stays the hard cap.
    const limit = Math.min(Math.max(Number(params.get("limit") ?? 500), 1), 500);
    // Paginates the owner-scoped path only (see buildQuery below) — the top-500
    // cap stays the default first page, this just lets a caller ask for the page
    // after it instead of being unable to reach anything past #500.
    const offset = Math.max(Number(params.get("offset") ?? 0), 0);

    const wantsSupport = team === SUPPORT_TEAM;

    // ---- 1) Support line gate -------------------------------------------------
    if (wantsSupport && !canReadSupport(session)) {
      // Deliberately indistinguishable from "no conversations": don't confirm the
      // line exists to someone probing for it.
      return empty();
    }

    let agent = String(params.get("agent") || "").trim().toLowerCase();
    let seeAll = params.get("all") === "1";
    // Read-only "campaign monitor" role: sees the whole sales Call Center + Moderation
    // pool (never self-scoped), but cannot send/mutate (enforced in the send routes).
    let monitorMode = false;

    // ---- 2) The session is authoritative when we have one ---------------------
    if (session) {
      const isMonitor =
        String(session.ar || "").toLowerCase() === "monitor" ||
        String(session.t || "").toLowerCase() === "campaign_monitor";
      const isManager =
        String(session.r || "").toLowerCase() === "admin" ||
        String(session.r || "").toLowerCase() === "manager" ||
        String(session.ar || "").toLowerCase() === "manager" ||
        String(session.ar || "").toLowerCase() === "supervisor";

      if (isMonitor) {
        // Monitor: the pool view, never scoped to a single owner.
        monitorMode = true;
        seeAll = false;
        agent = "";
      } else if (isManager) {
        // A manager may look at everything inside the scope they asked for.
        seeAll = seeAll || !agent;
      } else {
        // Everyone else sees exactly their own conversations, whatever they asked.
        seeAll = false;
        agent = String(session.u || "").toLowerCase();
      }
    }

    // Fail closed: a non-admin caller MUST identify itself, otherwise return
    // nothing so one agent can never see conversations owned by another.
    if (!seeAll && !agent && !monitorMode) return empty();

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing", conversations: [] },
        { status: 500 },
      );
    }

    // ---- 2b) Owner pre-scope --------------------------------------------------
    // For a per-agent view we MUST constrain the conversation query to that agent's
    // own numbers BEFORE the limit is applied. Otherwise the query fetches the top-N
    // most-recent conversations across the whole company first (birdie alone adds
    // hundreds a day) and only then filters by owner — so an agent whose newest chat
    // is a little older (e.g. sanad, whose inbound paused) can fall outside the
    // window and see an EMPTY inbox, and the result even flips with the limit value
    // because ties/NULLs order non-deterministically. Numbers are stored in the same
    // raw digit form in both tables, so an `.in()` matches exactly.
    /**
     * Who this view is scoped to — by OWNER USERNAME, not by their phone book.
     *
     * This used to read the agent's whole book (2,402 numbers for the largest),
     * cut it into chunks of 120 because a longer ?in=() blows PostgREST's URL
     * limit, and fire one request per chunk: about twenty round trips, merged
     * and re-sorted in Node. It worked, and on a quiet box nobody noticed.
     *
     * On 21 Oct it stopped working. The hypervisor was taking 75% of the CPU,
     * the API gateway was saturated, each round trip cost ~2.2s and one inbox
     * load took 58 seconds — while the browser polls every 12. Requests stacked
     * up faster than they finished and the machine never caught up.
     *
     * The join belongs in the database. `whatsapp_inbox_rows` is the
     * conversation joined to its owner, and the indexes it needs already exist,
     * so the same 500 rows come back in ONE request in about a second. The
     * owner's phone book is never fetched at all now, which also removes the
     * paging that was added here yesterday.
     *
     * 2026-11-04: the view now carries the owner's OWN columns too (name, brand,
     * lead status, source, purchase, first_contact), so an owner-scoped view
     * gets everything the list shows in that SAME one request. The separate
     * per-poll fan-out over customer_owners — ~5 chunked lookups every 12s for
     * every agent, the measured top request on the box — is gone for them.
     */
    let ownerScope: string[] | null = null;
    if (!seeAll && agent && !wantsSupport) {
      ownerScope = [agent];
    }

    // Campaign monitor: the whole sales Call Center + Moderation pool, for the
    // same reason as the per-agent case — the global top-N window would hide the
    // pool's chats behind everyone else's.
    if (monitorMode) {
      const { data: pool } = await supabase
        .from("call_center_agents")
        .select("username, team, brand, role, status")
        .in("team", ["moderation", "call_center"]);
      const eligibleUsernames = (pool || [])
        .filter((a) => {
          const role = String((a as { role?: string }).role || "").toLowerCase();
          const status = String((a as { status?: string }).status || "active").toLowerCase();
          if (role === "manager" || status === "inactive") return false;
          if ((a as { team?: string }).team === "call_center") {
            return ["birdie", "melsya"].includes(String((a as { brand?: string }).brand || "").toLowerCase());
          }
          return (a as { team?: string }).team === "moderation";
        })
        .map((a) => String((a as { username: string }).username || "").toLowerCase())
        .filter(Boolean);
      if (!eligibleUsernames.length) return empty();
      ownerScope = eligibleUsernames;
    }

    // ---- 3) Base conversation list, scoped by OWNER ---------------------------
    // One query either way. Scoped to an owner (an agent, or the monitor's pool)
    // it reads `whatsapp_inbox_rows` — the conversation already joined to its
    // owner in the database, now WITH the owner's own columns, so no second
    // lookup is needed. Unscoped (a manager, or the support queue, where chats
    // arrive unassigned) it reads the table directly, because those views must
    // include conversations that have no owner row at all and a join would drop
    // them — and for those the owner columns are filled by the fan-out below.
    const SELECT_COLS =
      "customer_phone, customer_name, last_message, last_message_at, last_message_direction, last_message_status, unread_count, status, updated_at, instance, is_group";
    // The owner-scoped view additionally returns the owner side in the same row.
    const SELECT_COLS_OWNED =
      SELECT_COLS +
      ", owner_username, owner_name, line_brand, owner_customer_name, hot_lead, source_campaign, source_platform, source_referral, lead_status, lead_note, lead_status_by, lead_status_at, purchase_product, purchase_price, purchase_at, first_contact_at";

    const buildQuery = (owners?: string[] | null) => {
      let q = (owners
        ? supabase.from("whatsapp_inbox_rows").select(SELECT_COLS_OWNED).in("owner_username", owners)
        : supabase.from("whatsapp_conversations").select(SELECT_COLS))
        // Postgres sorts NULL first on a DESC order by default, so a conversation
        // row that never got a last_message_at (an empty shell with no messages)
        // would otherwise jump to the very top of "newest first" instead of the
        // bottom — exactly where it has no business being.
        .order("last_message_at", { ascending: false, nullsFirst: false });
      // Owner-scoped (an agent, or the monitor pool) paginates via range() so a
      // book bigger than `limit` stays reachable past the first page — offset
      // defaults to 0, so an unchanged caller gets exactly the same rows .limit()
      // gave it. Every other view keeps the plain .limit(limit) it always had.
      q = owners ? q.range(offset, offset + limit - 1) : q.limit(limit);

      if (wantsSupport) {
        q = q.eq("instance", SUPPORT_INSTANCE);
      } else {
        // Every non-support view excludes the support line. `neq` alone would drop
        // legacy rows too (NULL <> 'birdie' is NULL, not true), so keep NULLs.
        q = q.or(`instance.is.null,instance.neq.${SUPPORT_INSTANCE}`);
      }

      // Archived conversations stay out of the working inbox. This is what keeps the
      // imported history usable: WhatsApp addressed most of it by an opaque privacy
      // id with no phone and no name, so surfacing all of it would bury the ~90
      // conversations an agent can actually act on under ~1,200 anonymous ones.
      // They remain fully stored and reachable with ?archived=1 or by search.
      if (!archived && !search) {
        q = q.neq("status", "archived");
      }

      if (search) {
        q = q.ilike("customer_phone", `%${search.replace(/\D/g, "")}%`);
      }

      if (excludeGroups) {
        q = q.eq("is_group", false);
      }

      return q;
    };

    type OwnerFields = {
      owner_username?: string | null;
      owner_name?: string | null;
      line_brand?: string | null;
      owner_customer_name?: string | null;
      hot_lead?: boolean | null;
      source_campaign?: string | null;
      source_platform?: string | null;
      source_referral?: Record<string, unknown> | null;
      lead_status?: string | null;
      lead_note?: string | null;
      lead_status_by?: string | null;
      lead_status_at?: string | null;
      purchase_product?: string | null;
      purchase_price?: number | null;
      purchase_at?: string | null;
      first_contact_at?: string | null;
      previous_owner_username?: string | null;
      previous_owner_name?: string | null;
      handed_off_at?: string | null;
    };
    type ConvRow = {
      customer_phone: string;
      customer_name: string | null;
      last_message: string | null;
      last_message_at: string | null;
      last_message_direction: string | null;
      last_message_status: string | null;
      unread_count: number | null;
      status: string | null;
      updated_at: string | null;
      instance: string | null;
      is_group: boolean | null;
    } & OwnerFields;
    // The database orders and limits it, so there is nothing left to merge or
    // re-sort here — and no chance of the merge putting a row in the wrong place.
    const { data: convData, error: convError } = await buildQuery(ownerScope);
    if (convError) {
      return NextResponse.json({ ok: false, error: convError.message, conversations: [] }, { status: 500 });
    }
    const convRows: ConvRow[] = (convData as ConvRow[]) || [];
    // True only for an owner-scoped request whose page came back completely
    // full — i.e. there may be more rows after this one or not.
    const hasMore = Boolean(ownerScope) && convRows.length === limit;

    // Reused below (after all merging) to flag a support-view contact whose
    // owner is NOT on the support team — i.e. a known sales customer, not a
    // stranger. Populated only when wantsSupport, since it means nothing
    // elsewhere.
    let supportTeamUsernamesForBadge: Set<string> | null = null;

    // Support is a shared queue scoped by INSTANCE (the dedicated line), but a
    // lead can be handed to it from any other line — see /lib/support-handoff —
    // and keeps that line's instance when it moves. Filtering by instance alone
    // then hides every handed-off conversation from the very team now assigned
    // to it, no matter how recent: the support inbox goes quiet while its real
    // queue, now sitting on other lines, is invisible. Merge in anything
    // currently owned by a support-team member, whatever instance it's on.
    if (wantsSupport) {
      const supportUsernames = (await rosterUsernames(supabase, SUPPORT_TEAM)).filter(Boolean);
      supportTeamUsernamesForBadge = new Set(supportUsernames);
      if (supportUsernames.length) {
        let ownedQ = supabase
          .from("whatsapp_inbox_rows")
          .select(SELECT_COLS)
          .in("owner_username", supportUsernames)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(limit);
        if (!archived && !search) ownedQ = ownedQ.neq("status", "archived");
        if (search) ownedQ = ownedQ.ilike("customer_phone", `%${search.replace(/\D/g, "")}%`);
        const { data: ownedRows } = await ownedQ;
        if (ownedRows?.length) {
          const seen = new Set(convRows.map((r) => String(r.customer_phone)));
          for (const r of ownedRows as ConvRow[]) {
            // Birdie Technical Support only — a Melsya customer handed off by
            // mistake (see /lib/support-handoff's own brand guard) must not
            // surface here just because ownership slipped to a support agent.
            const rowBrand = realBrandForInstance(r.instance);
            if (rowBrand && rowBrand !== "birdie") continue;
            if (!seen.has(String(r.customer_phone))) {
              convRows.push(r);
              seen.add(String(r.customer_phone));
            }
          }
          convRows.sort((a, b) => {
            const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : -Infinity;
            const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : -Infinity;
            return tb - ta;
          });
          if (convRows.length > limit) convRows.length = limit;
        }
      }
    }

    const phones = Array.from(
      new Set((convRows || []).map((r) => normalizeWhatsAppPhone(String(r.customer_phone || ""))).filter(Boolean)),
    );

    type OwnerMapValue = {
      owner_username: string | null;
      owner_name: string | null;
      line_brand: string | null;
      customer_name: string | null;
      hot_lead: boolean;
      source_campaign: string | null;
      source_platform: string | null;
      source_referral: Record<string, unknown> | null;
      lead_status: string | null;
      lead_note: string | null;
      lead_status_by: string | null;
      lead_status_at: string | null;
      purchase_product: string | null;
      purchase_price: number | null;
      purchase_at: string | null;
      first_contact_at: string | null;
      previous_owner_username: string | null;
      previous_owner_name: string | null;
      handed_off_at: string | null;
    };
    const fromOwnerFields = (o: OwnerFields, customerName: string | null): OwnerMapValue => ({
      owner_username: o.owner_username ?? null,
      owner_name: o.owner_name ?? null,
      line_brand: o.line_brand ?? null,
      customer_name: customerName,
      hot_lead: Boolean(o.hot_lead),
      lead_status: o.lead_status ?? null,
      lead_note: o.lead_note ?? null,
      lead_status_by: o.lead_status_by ?? null,
      lead_status_at: o.lead_status_at ?? null,
      purchase_product: o.purchase_product ?? null,
      purchase_price: o.purchase_price ?? null,
      purchase_at: o.purchase_at ?? null,
      first_contact_at: o.first_contact_at ?? null,
      previous_owner_username: o.previous_owner_username ?? null,
      previous_owner_name: o.previous_owner_name ?? null,
      handed_off_at: o.handed_off_at ?? null,
      source_campaign: o.source_campaign ?? null,
      source_platform: o.source_platform ?? null,
      source_referral: o.source_referral ?? null,
    });

    // ---- 4) Ownership map -----------------------------------------------------
    const ownerMap = new Map<string, OwnerMapValue>();
    if (ownerScope) {
      // Owner-scoped view: the owner columns rode in on the SAME rows (see the
      // view). No second query, no per-poll fan-out over customer_owners — this is
      // the path every agent polls, and the one the box was drowning under.
      for (const r of convRows) {
        const phone = normalizeWhatsAppPhone(String(r.customer_phone || ""));
        if (!phone) continue;
        ownerMap.set(phone, fromOwnerFields(r, r.owner_customer_name ?? null));
      }
    } else if (phones.length) {
      // Unscoped (manager / support): the conversation list came from the table,
      // which has no owner side, so look owners up here. Batched, because every
      // number goes into the URL and past roughly 3,100 characters the request is
      // refused with a 502 before it reaches PostgREST — one `.in()` with a whole
      // book crossed that at about 220 numbers. These views are few (managers,
      // the support queue), so the fan-out that mattered for agents is not on
      // this path.
      //
      // The failure was invisible and the opposite of safe. The error was discarded,
      // so the map came back empty, every conversation lost its owner, and the
      // owner-isolation filter below then dropped ALL of them — an agent with more
      // than ~220 customers saw "no conversations yet" with no error anywhere.
      // Two agents were in that state. So the error is surfaced now as well:
      // better a visible failure than a silently empty inbox.
      type OwnerRow = OwnerFields & { customer_phone: string; customer_name: string | null };
      const owners: OwnerRow[] = [];
      const OWNER_CHUNK = 120;
      for (let i = 0; i < phones.length; i += OWNER_CHUNK) {
        const { data, error } = await supabase
          .from("customer_owners")
          .select(
            "customer_phone, owner_username, owner_name, line_brand, customer_name, hot_lead, source_campaign, source_platform, source_referral, lead_status, lead_note, lead_status_by, lead_status_at, purchase_product, purchase_price, purchase_at, first_contact_at, previous_owner_username, previous_owner_name, handed_off_at",
          )
          .in("customer_phone", phones.slice(i, i + OWNER_CHUNK));
        if (error) {
          return NextResponse.json({ ok: false, error: error.message, conversations: [] }, { status: 500 });
        }
        if (data) owners.push(...(data as OwnerRow[]));
      }
      for (const o of owners) {
        ownerMap.set(normalizeWhatsAppPhone(String(o.customer_phone || "")), fromOwnerFields(o, o.customer_name ?? null));
      }
    }

    // ---- 4b) Live locks (who is viewing what right now) -----------------------
    const lockMap = new Map<string, { by: string; byName: string | null }>();
    if (locksEnabled() && phones.length) {
      const phoneSet = new Set(phones);
      // ONE query, not chunked: only conversations open RIGHT NOW hold a fresh
      // lock, so filtering by heartbeat alone returns a handful of rows however
      // long the phone list is — and we keep the ones we care about in Node. The
      // old code chunked this over all ~500 phones (another ~5 round trips every
      // poll), for a table that is only ever a few rows. Tolerate it being absent
      // (migration not run) — locks are a live convenience, never a reason to
      // fail loading the inbox. Shared for 5 s across callers (freshLocks).
      const locks = await freshLocks(supabase);
      for (const l of locks) {
        const phone = normalizeWhatsAppPhone(String((l as { customer_phone?: string }).customer_phone || ""));
        if (!phone || !phoneSet.has(phone)) continue;
        lockMap.set(phone, {
          by: String((l as { locked_by?: string }).locked_by || ""),
          byName: ((l as { locked_by_name?: string }).locked_by_name as string) ?? null,
        });
      }
    }

    // ---- 5) Merge + isolate ---------------------------------------------------
    let conversations: InboxConversation[] = (convRows || []).map((r) => {
      const phone = normalizeWhatsAppPhone(String(r.customer_phone || ""));
      const owner = ownerMap.get(phone);
      const held = lockMap.get(phone);
      return {
        phone,
        locked_by: held?.by ?? null,
        locked_by_name: held?.byName ?? null,
        // Prefer the name the owning agent saved; fall back to the name WhatsApp
        // itself reported. That fallback is what identifies imported history:
        // WhatsApp now addresses many chats by a privacy id instead of a phone
        // number, so the display name is all we have to show the agent.
        customer_name: owner?.customer_name ?? (r.customer_name as string) ?? null,
        last_message: previewOf(r.last_message),
        last_message_at: r.last_message_at || r.updated_at || null,
        // Who wrote that last line, and how far it got — the list shows a tick on
        // ours, nothing on the customer's, the way WhatsApp does.
        last_message_direction: (r.last_message_direction as string) ?? null,
        last_message_status: (r.last_message_status as string) ?? null,
        unread_count: Number(r.unread_count || 0),
        status: String(r.status || "open"),
        owner_username: owner?.owner_username ?? null,
        owner_name: owner?.owner_name ?? null,
        line_brand: owner?.line_brand ?? null,
        instance: (r.instance as string) ?? null,
        is_group: Boolean(r.is_group),
        hot_lead: owner?.hot_lead ?? false,
        lead_status: owner?.lead_status ?? null,
        lead_note: owner?.lead_note ?? null,
        lead_status_by: owner?.lead_status_by ?? null,
        lead_status_at: owner?.lead_status_at ?? null,
        purchase_product: owner?.purchase_product ?? null,
        purchase_price: owner?.purchase_price ?? null,
        purchase_at: owner?.purchase_at ?? null,
        first_contact_at: owner?.first_contact_at ?? null,
        previous_owner_username: owner?.previous_owner_username ?? null,
        previous_owner_name: owner?.previous_owner_name ?? null,
        handed_off_at: owner?.handed_off_at ?? null,
        owner_is_sales_customer: Boolean(
          wantsSupport &&
            owner?.owner_username &&
            supportTeamUsernamesForBadge &&
            !supportTeamUsernamesForBadge.has(owner.owner_username.toLowerCase()),
        ),
        source_campaign: owner?.source_campaign ?? null,
        source_platform: owner?.source_platform ?? null,
        source_referral: trimReferral(owner?.source_referral),
      };
    });

    // Support runs as a SHARED QUEUE: every support agent sees every support
    // conversation, because inbound support chats arrive unassigned and an
    // owner-only filter would leave the whole team staring at an empty inbox.
    // The sales inboxes keep their per-owner isolation.
    if (!seeAll && agent && !wantsSupport) {
      conversations = conversations.filter((c) => (c.owner_username || "").toLowerCase() === agent);
    }

    // Team scoping: restrict to conversations owned by agents in this team (used by
    // the Moderation and Support workspaces so their managers only see their own).
    // Support is already scoped by number above, and its conversations may still be
    // unassigned — so it must NOT be narrowed to owned-only here.
    if (team === "call_center" || team === "moderation") {
      const teamUsernames = new Set(await rosterUsernames(supabase, team));
      if (team === "call_center") {
        // The Call Center manager also needs UNASSIGNED numbers, to hand them to an
        // agent — so keep team-owned OR unassigned (support numbers were filtered
        // out above; moderation-owned stay excluded, since they're another team).
        conversations = conversations.filter((c) => {
          const owner = (c.owner_username || "").toLowerCase();
          return !owner || teamUsernames.has(owner);
        });
      } else {
        conversations = conversations.filter((c) =>
          teamUsernames.has((c.owner_username || "").toLowerCase()),
        );
      }
    }

    // Support isolation, part 2: the instance filter above only keeps the `birdie`
    // line out of other views. A support agent can also own conversations on
    // other brand lines (leads assigned before they moved teams), and a manager's
    // unscoped view has no owner filter to catch those — so also drop anything
    // owned by someone on the support team, unless this request IS the support
    // queue itself.
    if (!wantsSupport) {
      const supportUsernames = new Set(await rosterUsernames(supabase, SUPPORT_TEAM));
      if (supportUsernames.size) {
        conversations = conversations.filter(
          (c) => !supportUsernames.has((c.owner_username || "").toLowerCase()),
        );
      }
    }

    // Runtime line marks (the moderation backup lines) so the inbox chip can draw
    // each line's own colour. Hardcoded brand tags live in whatsapp-number-tags and
    // win there; these only cover the lines whose mark is set at link time.
    const lineTags: Record<string, NumberTag> = {};
    for (const l of moderationLines()) {
      if (!l.label && !l.color) continue;
      lineTags[l.key] = {
        label: l.label || l.key,
        title: l.label ? `خط مودريشن: ${l.label}` : l.key,
        tone: "brand",
        ...(l.color ? { color: l.color } : {}),
        ...(l.logo ? { logo: l.logo } : {}),
      };
    }

    return NextResponse.json({ ok: true, conversations, count: conversations.length, hasMore, lineTags });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load inbox";
    return NextResponse.json({ ok: false, error: message, conversations: [] }, { status: 500 });
  }
}
