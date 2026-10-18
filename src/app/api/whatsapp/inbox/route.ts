import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { selectInChunks, selectAllPages } from "@/lib/supabase-chunk";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, canReadSupport } from "@/lib/session";
import { SUPPORT_INSTANCE, SUPPORT_TEAM } from "@/lib/whatsapp-support";
import { locksEnabled } from "@/lib/whatsapp-locks-db";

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
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const session = readSession(request);

    const team = String(params.get("team") || "").trim().toLowerCase();
    const search = String(params.get("search") || "").trim();
    const archived = params.get("archived") === "1";
    // 500 by default. It was 200, which was comfortable when an agent owned a
    // hundred-odd customers; after the respond.io migration the smallest book is
    // ~390 and the largest ~2,900, so 200 cut most agents off mid-list. 500 is
    // the ceiling the query is batched for, and stays the hard cap.
    const limit = Math.min(Math.max(Number(params.get("limit") ?? 500), 1), 500);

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
    let ownedPhones: string[] | null = null;
    if (!seeAll && agent && !wantsSupport) {
      const { data: ownedRows } = await supabase
        .from("customer_owners")
        .select("customer_phone")
        .eq("owner_username", agent);
      ownedPhones = Array.from(
        new Set((ownedRows || []).map((r) => String((r as { customer_phone: string }).customer_phone || "")).filter(Boolean)),
      );
      // The agent owns nothing → nothing to show. Return early so we never fall back
      // to the unscoped firehose.
      if (!ownedPhones.length) return empty();
    }

    // Campaign monitor: pre-scope to EVERY number owned by the sales Call Center
    // (birdie/melsya) + Moderation pool (managers excluded), for the same reason as
    // the per-agent case — otherwise the global top-N window hides the pool's chats.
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
      // Paged. A plain select stops at 1,000 rows and says so only in a header the
      // client never sees, so the monitor's visible set was silently capped: the
      // pool owns 1,696 customers, 696 of them were invisible to her, and a
      // conversation that arrived today simply did not appear however often she
      // refreshed. The error is returned rather than dropped — a short list here
      // looks exactly like a quiet day.
      const { data: owned, error: ownedError } = await selectAllPages<{ customer_phone: string }>(
        (from, to) =>
          supabase
            .from("customer_owners")
            .select("customer_phone")
            .in("owner_username", eligibleUsernames)
            .range(from, to),
      );
      if (ownedError) {
        return NextResponse.json({ ok: false, error: ownedError.message }, { status: 500 });
      }
      ownedPhones = Array.from(
        new Set((owned || []).map((r) => String((r as { customer_phone: string }).customer_phone || "")).filter(Boolean)),
      );
      if (!ownedPhones.length) return empty();
    }

    // ---- 3) Base conversation list, scoped by NUMBER --------------------------
    // Applies the shared filters (support line, archived, search, ordering, limit)
    // to a query; `phoneChunk`, when given, restricts the query to that batch of the
    // agent's own numbers.
    const buildQuery = (phoneChunk?: string[]) => {
      let q = supabase
        .from("whatsapp_conversations")
        .select(
          "customer_phone, customer_name, last_message, last_message_at, last_message_direction, last_message_status, unread_count, status, updated_at, instance, is_group",
        )
        .order("last_message_at", { ascending: false })
        .limit(limit);

      if (phoneChunk) q = q.in("customer_phone", phoneChunk);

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
      return q;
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
    };
    let convRows: ConvRow[] = [];
    if (ownedPhones) {
      // Restrict to the agent's own numbers at the DB level (see 2b). A large book
      // (some agents own hundreds of numbers) would overflow a single .in() URL, so
      // batch it, then merge/sort/limit client-side to get the true most-recent page.
      const CHUNK = 120;
      const chunks: string[][] = [];
      for (let i = 0; i < ownedPhones.length; i += CHUNK) chunks.push(ownedPhones.slice(i, i + CHUNK));
      const results = await Promise.all(chunks.map((c) => buildQuery(c)));
      for (const { data, error } of results) {
        if (error) {
          return NextResponse.json({ ok: false, error: error.message, conversations: [] }, { status: 500 });
        }
        if (data) convRows.push(...(data as ConvRow[]));
      }
      convRows.sort((a, b) => {
        const ta = a.last_message_at || a.updated_at || "";
        const tb = b.last_message_at || b.updated_at || "";
        return tb.localeCompare(ta);
      });
      convRows = convRows.slice(0, limit);
    } else {
      const { data, error: convError } = await buildQuery();
      if (convError) {
        return NextResponse.json({ ok: false, error: convError.message, conversations: [] }, { status: 500 });
      }
      convRows = (data as ConvRow[]) || [];
    }

    const phones = Array.from(
      new Set((convRows || []).map((r) => normalizeWhatsAppPhone(String(r.customer_phone || ""))).filter(Boolean)),
    );

    type OwnerRow = {
      customer_phone: string;
      owner_username: string | null;
      owner_name: string | null;
      line_brand: string | null;
      customer_name: string | null;
      hot_lead?: boolean;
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
    };

    // ---- 4) Ownership map -----------------------------------------------------
    const ownerMap = new Map<
      string,
      {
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
      }
    >();
    if (phones.length) {
      // Batched, for the same reason the conversation query above is batched: every
      // number goes into the URL, and past roughly 3,100 characters the request is
      // refused with a 502 before it reaches PostgREST. One `.in()` with an agent's
      // whole book crossed that at about 220 numbers.
      //
      // The failure was invisible and the opposite of safe. The error was discarded,
      // so the map came back empty, every conversation lost its owner, and the
      // owner-isolation filter below then dropped ALL of them — an agent with more
      // than ~220 customers saw "no conversations yet" with no error anywhere.
      // Two agents were in that state. So the error is surfaced now as well:
      // better a visible failure than a silently empty inbox.
      const owners: OwnerRow[] = [];
      const OWNER_CHUNK = 120;
      for (let i = 0; i < phones.length; i += OWNER_CHUNK) {
        const { data, error } = await supabase
          .from("customer_owners")
          .select(
            "customer_phone, owner_username, owner_name, line_brand, customer_name, hot_lead, source_campaign, source_platform, source_referral, lead_status, lead_note, lead_status_by, lead_status_at, purchase_product, purchase_price, purchase_at, first_contact_at",
          )
          .in("customer_phone", phones.slice(i, i + OWNER_CHUNK));
        if (error) {
          return NextResponse.json({ ok: false, error: error.message, conversations: [] }, { status: 500 });
        }
        if (data) owners.push(...(data as OwnerRow[]));
      }
      for (const o of owners) {
        ownerMap.set(normalizeWhatsAppPhone(String(o.customer_phone || "")), {
          owner_username: o.owner_username ?? null,
          owner_name: o.owner_name ?? null,
          line_brand: o.line_brand ?? null,
          customer_name: o.customer_name ?? null,
          hot_lead: Boolean((o as { hot_lead?: boolean }).hot_lead),
          lead_status: (o as { lead_status?: string }).lead_status ?? null,
          lead_note: (o as { lead_note?: string }).lead_note ?? null,
          lead_status_by: (o as { lead_status_by?: string }).lead_status_by ?? null,
          lead_status_at: (o as { lead_status_at?: string }).lead_status_at ?? null,
          purchase_product: (o as { purchase_product?: string }).purchase_product ?? null,
          purchase_price: (o as { purchase_price?: number }).purchase_price ?? null,
          purchase_at: (o as { purchase_at?: string }).purchase_at ?? null,
          first_contact_at: (o as { first_contact_at?: string }).first_contact_at ?? null,
          source_campaign: (o as { source_campaign?: string }).source_campaign ?? null,
          source_platform: (o as { source_platform?: string }).source_platform ?? null,
          source_referral: (o as { source_referral?: Record<string, unknown> }).source_referral ?? null,
        });
      }
    }

    // ---- 4b) Live locks (who is viewing what right now) -----------------------
    const lockMap = new Map<string, { by: string; byName: string | null }>();
    if (locksEnabled() && phones.length) {
      const fresh = new Date(Date.now() - 45 * 1000).toISOString();
      // Tolerate the locks table not existing yet (migration not run) — locks are
      // a live convenience, never a reason to fail loading the inbox.
      // Batched for the same URL-length reason as the ownership map above; this
      // one is the same `phones` array, so it failed for the same agents.
      const { data: locks } = await selectInChunks<{
        customer_phone: string;
        locked_by: string | null;
        locked_by_name: string | null;
      }>(phones, (chunk) =>
        supabase
          .from("whatsapp_conversation_locks")
          .select("customer_phone, locked_by, locked_by_name, heartbeat_at")
          .in("customer_phone", chunk)
          .gt("heartbeat_at", fresh),
      );
      for (const l of locks) {
        lockMap.set(normalizeWhatsAppPhone(String(l.customer_phone || "")), {
          by: String(l.locked_by || ""),
          byName: (l.locked_by_name as string) ?? null,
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
        last_message: String(r.last_message || ""),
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
        source_campaign: owner?.source_campaign ?? null,
        source_platform: owner?.source_platform ?? null,
        source_referral: owner?.source_referral ?? null,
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
      const { data: teamAgents } = await supabase
        .from("call_center_agents")
        .select("username")
        .eq("team", team);
      const teamUsernames = new Set(
        (teamAgents || []).map((a) => String((a as { username: string }).username || "").toLowerCase()),
      );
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

    return NextResponse.json({ ok: true, conversations, count: conversations.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load inbox";
    return NextResponse.json({ ok: false, error: message, conversations: [] }, { status: 500 });
  }
}
