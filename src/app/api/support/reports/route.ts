import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { readSession } from "@/lib/session";
import { SUPPORT_INSTANCE } from "@/lib/whatsapp-support";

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

/**
 * GET /api/support/reports — a manager overview of the Birdie support section:
 * totals (conversations, unread, unassigned) and, per agent, how many chats are
 * assigned to them and how many messages they've sent on the support line.
 */
export async function GET(req: NextRequest) {
  if (!canManageSupport(req)) return NextResponse.json({ ok: false, error: "not allowed" }, { status: 403 });
  const supabase = getSupabaseAdmin();
  if (!supabase) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  // Support agents.
  const { data: agentRows } = await supabase
    .from("call_center_agents")
    .select("username, display_name, sip_extension, status")
    .eq("team", "birdie_support");
  const agents = (agentRows || []) as Array<{ username: string; display_name: string | null; sip_extension: string | null; status: string | null }>;

  // Support conversations (non-archived) on the birdie line.
  const { data: convRows } = await supabase
    .from("whatsapp_conversations")
    .select("customer_phone, unread_count")
    .eq("instance", SUPPORT_INSTANCE)
    .neq("status", "archived")
    .limit(5000);
  const convs = (convRows || []) as Array<{ customer_phone: string; unread_count: number | null }>;
  const phones = Array.from(new Set(convs.map((c) => String(c.customer_phone || "").replace(/\D/g, "")).filter(Boolean)));
  const unread = convs.filter((c) => Number(c.unread_count || 0) > 0).length;

  // Ownership for those phones.
  const ownerByPhone = new Map<string, string>();
  if (phones.length) {
    // Chunk the IN() to stay within URL limits.
    for (let i = 0; i < phones.length; i += 300) {
      const chunk = phones.slice(i, i + 300);
      const { data: owners } = await supabase
        .from("customer_owners")
        .select("customer_phone, owner_username")
        .in("customer_phone", chunk);
      for (const o of owners || []) {
        const p = String((o as { customer_phone?: string }).customer_phone || "").replace(/\D/g, "");
        const u = String((o as { owner_username?: string }).owner_username || "").toLowerCase();
        if (p && u) ownerByPhone.set(p, u);
      }
    }
  }
  const assignedCount = new Map<string, number>();
  let unassigned = 0;
  for (const p of phones) {
    const owner = ownerByPhone.get(p);
    if (owner) assignedCount.set(owner, (assignedCount.get(owner) || 0) + 1);
    else unassigned += 1;
  }

  // Messages each agent has SENT on the support line.
  const sentByAgent = new Map<string, number>();
  await Promise.all(
    agents.map(async (a) => {
      const { count } = await supabase
        .from("whatsapp_messages")
        .select("id", { count: "exact", head: true })
        .eq("direction", "outbound")
        .eq("agent_id", a.username)
        .filter("raw_payload->>instance", "eq", SUPPORT_INSTANCE);
      sentByAgent.set(a.username.toLowerCase(), count ?? 0);
    }),
  );

  const perAgent = agents
    .map((a) => ({
      username: a.username,
      name: a.display_name || a.username,
      ext: a.sip_extension,
      status: a.status,
      assigned: assignedCount.get(a.username.toLowerCase()) || 0,
      sent: sentByAgent.get(a.username.toLowerCase()) || 0,
    }))
    .sort((x, y) => y.assigned - x.assigned);

  return NextResponse.json({
    ok: true,
    totals: { conversations: phones.length, unread, unassigned },
    agents: perAgent,
  });
}
