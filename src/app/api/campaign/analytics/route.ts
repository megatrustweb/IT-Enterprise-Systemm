import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { selectAllPages } from "@/lib/supabase-chunk";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Agent is supposed to answer a new lead within this many minutes (SLA). */
const SLA_MINUTES = 15;

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type OwnerRow = {
  customer_phone: string;
  owner_username: string | null;
  owner_name: string | null;
  line_brand: string | null;
  customer_name: string | null;
  hot_lead: boolean | null;
  has_sale: boolean | null;
  source_platform: string | null;
};

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * GET /api/campaign/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&agent=<username|all>&brand=<birdie|melsya|all>
 *
 * Campaign monitoring metrics over the sales Call Center (birdie/melsya) + Moderation
 * pool (managers excluded — the same pool inbound is auto-distributed to). Everything
 * is scoped to that pool, so it's safe for the read-only monitor (Toqa) and managers.
 */
export async function GET(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!isReadOnlyMonitor(session) && !canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }

  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const p = req.nextUrl.searchParams;
  const from = String(p.get("from") || "").slice(0, 10);
  const to = String(p.get("to") || "").slice(0, 10);
  const agentFilter = String(p.get("agent") || "all").toLowerCase();
  const brandFilter = String(p.get("brand") || "all").toLowerCase();
  if (!from || !to) return NextResponse.json({ ok: false, error: "from and to are required" }, { status: 400 });
  const fromIso = `${from}T00:00:00.000Z`;
  const toIso = `${to}T23:59:59.999Z`;

  // ---- 1) Eligible pool ------------------------------------------------------
  const { data: pool } = await supabase
    .from("call_center_agents")
    .select("username, display_name, team, brand, role, status")
    .in("team", ["moderation", "call_center"]);
  const eligible = (pool || []).filter((a) => {
    const role = String((a as { role?: string }).role || "").toLowerCase();
    const status = String((a as { status?: string }).status || "active").toLowerCase();
    if (role === "manager" || status === "inactive") return false;
    if ((a as { team?: string }).team === "call_center") {
      return ["birdie", "melsya"].includes(String((a as { brand?: string }).brand || "").toLowerCase());
    }
    return (a as { team?: string }).team === "moderation";
  });
  const nameByUser = new Map<string, string>();
  for (const a of eligible) nameByUser.set(String((a as { username: string }).username).toLowerCase(), String((a as { display_name?: string }).display_name || (a as { username: string }).username));
  let eligibleUsernames = eligible.map((a) => String((a as { username: string }).username).toLowerCase());
  if (agentFilter !== "all") eligibleUsernames = eligibleUsernames.filter((u) => u === agentFilter);
  if (!eligibleUsernames.length) {
    return NextResponse.json({ ok: true, empty: true, agents: [] });
  }

  // ---- 2) Owned leads (owner map) -------------------------------------------
  const owners: OwnerRow[] = [];
  for (const c of chunk(eligibleUsernames, 100)) {
    // Paged. PostgREST caps a plain select at 1,000 rows without saying so, and
    // this pool owns more than that — the dashboard read 0 conversations on a day
    // with 26 inbound messages because the customer who wrote in was row 1,001.
    const { data, error } = await selectAllPages<OwnerRow>((from, to) =>
      supabase
        .from("customer_owners")
        .select("customer_phone, owner_username, owner_name, line_brand, customer_name, hot_lead, has_sale, source_platform")
        .in("owner_username", c)
        .range(from, to),
    );
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    for (const o of (data || []) as OwnerRow[]) {
      if (brandFilter !== "all" && String(o.line_brand || "").toLowerCase() !== brandFilter) continue;
      owners.push(o);
    }
  }
  const ownerByPhone = new Map<string, OwnerRow>();
  for (const o of owners) ownerByPhone.set(normalizeWhatsAppPhone(String(o.customer_phone || "")), o);
  const ownedPhones = Array.from(ownerByPhone.keys());
  if (!ownedPhones.length) {
    return NextResponse.json({ ok: true, empty: true, agents: Array.from(nameByUser.entries()).map(([username, name]) => ({ username, name })) });
  }

  // ---- 3) Messages in range (inbound + outbound) for those leads ------------
  type Msg = { customer_phone: string; direction: string; created_at: string };
  const msgs: Msg[] = [];
  for (const c of chunk(ownedPhones, 120)) {
    // Paged for the same reason: 120 busy customers over a 30-day range pass 1,000
    // messages easily, and the ones past the cap would vanish from every number on
    // the page — response rate and reply time included.
    const { data, error } = await selectAllPages<Msg>((from, to) =>
      supabase
        .from("whatsapp_messages")
        .select("customer_phone, direction, created_at")
        .in("customer_phone", c)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    );
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    for (const m of (data || []) as Msg[]) msgs.push(m);
  }

  // Per customer: first inbound (in range) + first outbound after it.
  const perCust = new Map<string, { firstIn: string | null; firstReply: string | null }>();
  for (const m of msgs) {
    const phone = normalizeWhatsAppPhone(String(m.customer_phone || ""));
    if (!ownerByPhone.has(phone)) continue;
    const rec = perCust.get(phone) || { firstIn: null, firstReply: null };
    if (m.direction === "inbound") {
      if (!rec.firstIn) rec.firstIn = m.created_at;
    } else if (m.direction === "outbound") {
      if (rec.firstIn && !rec.firstReply && m.created_at >= rec.firstIn) rec.firstReply = m.created_at;
    }
    perCust.set(phone, rec);
  }

  // ---- 4) Aggregate ---------------------------------------------------------
  const byDay = new Map<string, Set<string>>(); // day -> set of customer phones (first inbound that day)
  const platform = { facebook: 0, instagram: 0, snapchat: 0, other: 0 };
  const status = { hot: 0, sale: 0, cold: 0 };
  let responded = 0;
  let respondableTotal = 0;
  let sumMinutes = 0;
  const perAgent = new Map<string, { name: string; conversations: number; responded: number; sumMin: number; hot: number; sale: number; cold: number }>();

  let conversations = 0;
  for (const [phone, rec] of perCust.entries()) {
    if (!rec.firstIn) continue; // no inbound in range → not a conversation in this window
    conversations++;
    const owner = ownerByPhone.get(phone)!;
    const ou = String(owner.owner_username || "").toLowerCase();
    const aName = nameByUser.get(ou) || owner.owner_name || ou || "—";
    const day = rec.firstIn.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, new Set());
    byDay.get(day)!.add(phone);

    const plat = String(owner.source_platform || "").toLowerCase();
    if (plat === "facebook") platform.facebook++;
    else if (plat === "instagram") platform.instagram++;
    else if (plat === "snapchat") platform.snapchat++;
    else platform.other++;

    const isHot = Boolean(owner.hot_lead);
    const isSale = Boolean(owner.has_sale);
    const bucket = isSale ? "sale" : isHot ? "hot" : "cold";
    status[bucket]++;

    respondableTotal++;
    let respMin = 0;
    let didRespond = false;
    if (rec.firstReply) {
      respMin = (new Date(rec.firstReply).getTime() - new Date(rec.firstIn).getTime()) / 60000;
      if (respMin <= SLA_MINUTES) {
        responded++;
        didRespond = true;
        sumMinutes += respMin;
      }
    }

    const pa = perAgent.get(ou) || { name: aName, conversations: 0, responded: 0, sumMin: 0, hot: 0, sale: 0, cold: 0 };
    pa.conversations++;
    if (didRespond) {
      pa.responded++;
      pa.sumMin += respMin;
    }
    pa[bucket]++;
    perAgent.set(ou, pa);
  }

  const perDay = Array.from(byDay.entries())
    .map(([day, set]) => ({ day, count: set.size }))
    .sort((a, b) => a.day.localeCompare(b.day));

  const agentsOut = Array.from(perAgent.entries()).map(([username, a]) => ({
    username,
    name: a.name,
    conversations: a.conversations,
    responseRate: a.conversations ? Math.round((a.responded / a.conversations) * 100) : 0,
    avgResponseMinutes: a.responded ? Math.round((a.sumMin / a.responded) * 10) / 10 : null,
    hot: a.hot,
    sale: a.sale,
    cold: a.cold,
  })).sort((a, b) => b.conversations - a.conversations);

  return NextResponse.json({
    ok: true,
    range: { from, to },
    slaMinutes: SLA_MINUTES,
    totals: {
      conversations,
      responseRate: respondableTotal ? Math.round((responded / respondableTotal) * 100) : 0,
      avgResponseMinutes: responded ? Math.round((sumMinutes / responded) * 10) / 10 : null,
      responded,
    },
    platform,
    leadStatus: status,
    perDay,
    agents: agentsOut,
    // The full agent option list for the filter dropdown (whole pool, not just those with data).
    agentOptions: Array.from(nameByUser.entries()).map(([username, name]) => ({ username, name })),
  });
}
