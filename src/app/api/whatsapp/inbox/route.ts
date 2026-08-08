import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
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
    const limit = Math.min(Math.max(Number(params.get("limit") ?? 200), 1), 500);

    const wantsSupport = team === SUPPORT_TEAM;

    // ---- 1) Support line gate -------------------------------------------------
    if (wantsSupport && !canReadSupport(session)) {
      // Deliberately indistinguishable from "no conversations": don't confirm the
      // line exists to someone probing for it.
      return empty();
    }

    let agent = String(params.get("agent") || "").trim().toLowerCase();
    let seeAll = params.get("all") === "1";

    // ---- 2) The session is authoritative when we have one ---------------------
    if (session) {
      const isManager =
        String(session.r || "").toLowerCase() === "admin" ||
        String(session.r || "").toLowerCase() === "manager" ||
        String(session.ar || "").toLowerCase() === "manager" ||
        String(session.ar || "").toLowerCase() === "supervisor";

      if (isManager) {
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
    if (!seeAll && !agent) return empty();

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing", conversations: [] },
        { status: 500 },
      );
    }

    // ---- 3) Base conversation list, scoped by NUMBER --------------------------
    let convQuery = supabase
      .from("whatsapp_conversations")
      .select(
        "customer_phone, customer_name, last_message, last_message_at, unread_count, status, updated_at, instance, is_group",
      )
      .order("last_message_at", { ascending: false })
      .limit(limit);

    if (wantsSupport) {
      convQuery = convQuery.eq("instance", SUPPORT_INSTANCE);
    } else {
      // Every non-support view excludes the support line. `neq` alone would drop
      // legacy rows too (NULL <> 'birdie' is NULL, not true), so keep NULLs.
      convQuery = convQuery.or(`instance.is.null,instance.neq.${SUPPORT_INSTANCE}`);
    }

    // Archived conversations stay out of the working inbox. This is what keeps the
    // imported history usable: WhatsApp addressed most of it by an opaque privacy
    // id with no phone and no name, so surfacing all of it would bury the ~90
    // conversations an agent can actually act on under ~1,200 anonymous ones.
    // They remain fully stored and reachable with ?archived=1 or by search.
    if (!archived && !search) {
      convQuery = convQuery.neq("status", "archived");
    }

    if (search) {
      convQuery = convQuery.ilike("customer_phone", `%${search.replace(/\D/g, "")}%`);
    }

    const { data: convRows, error: convError } = await convQuery;
    if (convError) {
      return NextResponse.json({ ok: false, error: convError.message, conversations: [] }, { status: 500 });
    }

    const phones = Array.from(
      new Set((convRows || []).map((r) => normalizeWhatsAppPhone(String(r.customer_phone || ""))).filter(Boolean)),
    );

    // ---- 4) Ownership map -----------------------------------------------------
    const ownerMap = new Map<
      string,
      { owner_username: string | null; owner_name: string | null; line_brand: string | null; customer_name: string | null; hot_lead: boolean; source_campaign: string | null }
    >();
    if (phones.length) {
      const { data: owners } = await supabase
        .from("customer_owners")
        .select("customer_phone, owner_username, owner_name, line_brand, customer_name, hot_lead, source_campaign")
        .in("customer_phone", phones);
      for (const o of owners || []) {
        ownerMap.set(normalizeWhatsAppPhone(String(o.customer_phone || "")), {
          owner_username: o.owner_username ?? null,
          owner_name: o.owner_name ?? null,
          line_brand: o.line_brand ?? null,
          customer_name: o.customer_name ?? null,
          hot_lead: Boolean((o as { hot_lead?: boolean }).hot_lead),
          source_campaign: (o as { source_campaign?: string }).source_campaign ?? null,
        });
      }
    }

    // ---- 4b) Live locks (who is viewing what right now) -----------------------
    const lockMap = new Map<string, { by: string; byName: string | null }>();
    if (locksEnabled() && phones.length) {
      const fresh = new Date(Date.now() - 45 * 1000).toISOString();
      // Tolerate the locks table not existing yet (migration not run) — locks are
      // a live convenience, never a reason to fail loading the inbox.
      const { data: locks } = await supabase
        .from("whatsapp_conversation_locks")
        .select("customer_phone, locked_by, locked_by_name, heartbeat_at")
        .in("customer_phone", phones)
        .gt("heartbeat_at", fresh);
      for (const l of locks || []) {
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
        unread_count: Number(r.unread_count || 0),
        status: String(r.status || "open"),
        owner_username: owner?.owner_username ?? null,
        owner_name: owner?.owner_name ?? null,
        line_brand: owner?.line_brand ?? null,
        instance: (r.instance as string) ?? null,
        is_group: Boolean(r.is_group),
        hot_lead: owner?.hot_lead ?? false,
        source_campaign: owner?.source_campaign ?? null,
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
