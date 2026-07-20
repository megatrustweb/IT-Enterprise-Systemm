import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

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
};

/**
 * GET /api/whatsapp/inbox
 * Query: agent=<username>  all=1 (admin/manager sees everything)  search=  limit=
 * Returns the unified conversation list enriched with ownership.
 * Isolation: an agent (all!=1) only sees conversations they own.
 */
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const agent = String(params.get("agent") || "").trim().toLowerCase();
    const seeAll = params.get("all") === "1";
    const team = String(params.get("team") || "").trim().toLowerCase();
    const search = String(params.get("search") || "").trim();
    const limit = Math.min(Math.max(Number(params.get("limit") ?? 200), 1), 500);

    // Fail closed: only admin/manager (all=1) may see everything. A non-admin caller
    // MUST identify itself with agent=<username>; otherwise return nothing so one
    // agent can never see conversations owned by another.
    if (!seeAll && !agent) {
      return NextResponse.json({ ok: true, conversations: [], count: 0 });
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json(
        { ok: false, error: "Supabase server environment variables are missing", conversations: [] },
        { status: 500 },
      );
    }

    // 1) Base conversation list.
    let convQuery = supabase
      .from("whatsapp_conversations")
      .select("customer_phone, last_message, last_message_at, unread_count, status, updated_at")
      .order("last_message_at", { ascending: false })
      .limit(limit);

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

    // 2) Ownership map.
    const ownerMap = new Map<
      string,
      { owner_username: string | null; owner_name: string | null; line_brand: string | null; customer_name: string | null }
    >();
    if (phones.length) {
      const { data: owners } = await supabase
        .from("customer_owners")
        .select("customer_phone, owner_username, owner_name, line_brand, customer_name")
        .in("customer_phone", phones);
      for (const o of owners || []) {
        ownerMap.set(normalizeWhatsAppPhone(String(o.customer_phone || "")), {
          owner_username: o.owner_username ?? null,
          owner_name: o.owner_name ?? null,
          line_brand: o.line_brand ?? null,
          customer_name: o.customer_name ?? null,
        });
      }
    }

    // 3) Merge + isolate.
    let conversations: InboxConversation[] = (convRows || []).map((r) => {
      const phone = normalizeWhatsAppPhone(String(r.customer_phone || ""));
      const owner = ownerMap.get(phone);
      return {
        phone,
        customer_name: owner?.customer_name ?? null,
        last_message: String(r.last_message || ""),
        last_message_at: r.last_message_at || r.updated_at || null,
        unread_count: Number(r.unread_count || 0),
        status: String(r.status || "open"),
        owner_username: owner?.owner_username ?? null,
        owner_name: owner?.owner_name ?? null,
        line_brand: owner?.line_brand ?? null,
      };
    });

    if (!seeAll && agent) {
      conversations = conversations.filter((c) => (c.owner_username || "").toLowerCase() === agent);
    }

    // Team scoping: restrict to conversations owned by agents in this team (used by
    // the Moderation workspace so its manager only sees moderation conversations).
    if (team === "call_center" || team === "moderation") {
      const { data: teamAgents } = await supabase
        .from("call_center_agents")
        .select("username")
        .eq("team", team);
      const teamUsernames = new Set(
        (teamAgents || []).map((a) => String((a as { username: string }).username || "").toLowerCase()),
      );
      conversations = conversations.filter((c) =>
        teamUsernames.has((c.owner_username || "").toLowerCase()),
      );
    }

    return NextResponse.json({ ok: true, conversations, count: conversations.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load inbox";
    return NextResponse.json({ ok: false, error: message, conversations: [] }, { status: 500 });
  }
}
