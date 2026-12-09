import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { selectAllPages } from "@/lib/supabase-chunk";
import { evolutionLineAgents } from "@/lib/whatsapp-evolution-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Agent is supposed to answer a new lead within this many minutes (SLA). */
const SLA_MINUTES = 15;

/**
 * Product lines that ride Melsya's shared, Birdie-staffed inbox/team. Agents
 * on these lines often still carry `brand: "birdie"` on their own row (and
 * Mismon/Iboria aren't a `call_center_agents.brand` value at all), so neither
 * the owner's brand nor line_brand can tell them apart. Each one's Evolution
 * instance + evolution-lines.json `distribute_to` roster is the ground truth
 * instead — see the instance note further down.
 */
const INSTANCE_BRANDS: Record<string, string> = {
  melsya: "melsya_2",
  mismon: "mismon",
  iboria: "iboria",
};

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
  source_campaign: string | null;
};

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * GET /api/campaign/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD&agent=<username|all>&brand=<birdie|melsya|mismon|iboria|all>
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

  // Which agents are actually "registered" on the selected brand (for the Agent
  // dropdown, and — for the Melsya family — to scope the owner fetch too).
  // Birdie keeps its own dedicated call-center team; Melsya/Mismon/Iboria each
  // use that line's evolution-lines.json roster, since agents there can be
  // shared across sister lines or still carry brand:"birdie" on their own row.
  let brandAgentUsernames: Set<string> | null = null;
  if (brandFilter === "birdie") {
    brandAgentUsernames = new Set(
      eligible
        .filter(
          (a) =>
            (a as { team?: string }).team === "call_center" &&
            String((a as { brand?: string }).brand || "").toLowerCase() === "birdie",
        )
        .map((a) => String((a as { username: string }).username).toLowerCase()),
    );
  } else if (INSTANCE_BRANDS[brandFilter]) {
    brandAgentUsernames = new Set((evolutionLineAgents(INSTANCE_BRANDS[brandFilter]) || []).map((u) => u.toLowerCase()));
  }

  let eligibleUsernames = eligible.map((a) => String((a as { username: string }).username).toLowerCase());
  if (INSTANCE_BRANDS[brandFilter] && brandAgentUsernames?.size) {
    eligibleUsernames = eligibleUsernames.filter((u) => brandAgentUsernames!.has(u));
  }
  if (agentFilter !== "all") eligibleUsernames = eligibleUsernames.filter((u) => u === agentFilter);
  if (!eligibleUsernames.length) {
    return NextResponse.json({ ok: true, empty: true, agents: [] });
  }

  // ---- 2) Owned leads (owner map) -------------------------------------------
  const ownersRaw: OwnerRow[] = [];
  for (const c of chunk(eligibleUsernames, 100)) {
    // Paged. PostgREST caps a plain select at 1,000 rows without saying so, and
    // this pool owns more than that — the dashboard read 0 conversations on a day
    // with 26 inbound messages because the customer who wrote in was row 1,001.
    const { data, error } = await selectAllPages<OwnerRow>((from, to) =>
      supabase
        .from("customer_owners")
        .select("customer_phone, owner_username, owner_name, line_brand, customer_name, hot_lead, has_sale, source_platform, source_campaign")
        .in("owner_username", c)
        .range(from, to),
    );
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }
    for (const o of (data || []) as OwnerRow[]) ownersRaw.push(o);
  }

  /**
   * Melysa's number (melsya_2) is a shared Birdie-staffed inbox — most of the
   * agents who own a melsya_2 lead still carry `brand: "birdie"` on their own
   * agent row, so filtering by the OWNER's brand (line_brand) misses most real
   * Melysa leads. Mismon/Iboria aren't a line_brand value at all (they share
   * Melsya's brand for CRM routing). For all three, trust the conversation's
   * actual instance instead — the ground truth of which number the lead
   * arrived on.
   */
  const instanceByPhone = new Map<string, string>();
  if (INSTANCE_BRANDS[brandFilter] && ownersRaw.length) {
    const phones = ownersRaw.map((o) => normalizeWhatsAppPhone(String(o.customer_phone || "")));
    for (const c of chunk(phones, 150)) {
      const { data } = await selectAllPages<{ customer_phone: string; instance: string | null }>((from, to) =>
        supabase
          .from("whatsapp_conversations")
          .select("customer_phone, instance")
          .in("customer_phone", c)
          .range(from, to),
      );
      for (const row of data || []) {
        instanceByPhone.set(normalizeWhatsAppPhone(String(row.customer_phone || "")), String(row.instance || "").toLowerCase());
      }
    }
  }

  const owners: OwnerRow[] = [];
  for (const o of ownersRaw) {
    if (INSTANCE_BRANDS[brandFilter]) {
      const phone = normalizeWhatsAppPhone(String(o.customer_phone || ""));
      if (instanceByPhone.get(phone) !== INSTANCE_BRANDS[brandFilter]) continue;
    } else if (brandFilter !== "all" && String(o.line_brand || "").toLowerCase() !== brandFilter) {
      continue;
    }
    owners.push(o);
  }
  const ownerByPhone = new Map<string, OwnerRow>();
  for (const o of owners) ownerByPhone.set(normalizeWhatsAppPhone(String(o.customer_phone || "")), o);
  const ownedPhones = Array.from(ownerByPhone.keys());
  if (!ownedPhones.length) {
    return NextResponse.json({
      ok: true,
      empty: true,
      agents: Array.from(nameByUser.entries())
        .filter(([username]) => !brandAgentUsernames || brandAgentUsernames.has(username))
        .map(([username, name]) => ({ username, name })),
    });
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
  const platform = { facebook: 0, instagram: 0, snapchat: 0, whatsapp_campaign: 0, other: 0 };
  // Confirmed sales (has_sale) split by the ad source the lead first arrived on.
  // Sums to leadStatus.sale, so the per-channel breakdown reconciles with the total.
  const platformSales = { facebook: 0, instagram: 0, snapchat: 0, whatsapp_campaign: 0, other: 0 };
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

    // "Other" used to hide two very different crowds: nobody-knows-how and
    // someone who replied because WE messaged them first with a campaign
    // blast. The second is a real, countable channel, so it gets its own
    // slice instead of disappearing into "Other" — but only when there is no
    // ad click to credit instead, so a customer is still counted once.
    const plat = String(owner.source_platform || "").toLowerCase();
    const fromCampaign = !plat && Boolean(owner.source_campaign);
    if (plat === "facebook") platform.facebook++;
    else if (plat === "instagram") platform.instagram++;
    else if (plat === "snapchat") platform.snapchat++;
    else if (fromCampaign) platform.whatsapp_campaign++;
    else platform.other++;

    const isHot = Boolean(owner.hot_lead);
    const isSale = Boolean(owner.has_sale);
    const bucket = isSale ? "sale" : isHot ? "hot" : "cold";
    status[bucket]++;

    // Count this confirmed sale under its ad source.
    if (isSale) {
      if (plat === "facebook") platformSales.facebook++;
      else if (plat === "instagram") platformSales.instagram++;
      else if (plat === "snapchat") platformSales.snapchat++;
      else if (fromCampaign) platformSales.whatsapp_campaign++;
      else platformSales.other++;
    }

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
    platformSales,
    leadStatus: status,
    perDay,
    agents: agentsOut,
    // The agent option list for the filter dropdown — the whole pool for "all
    // brands", or just the agents registered on the selected brand/line.
    agentOptions: Array.from(nameByUser.entries())
      .filter(([username]) => !brandAgentUsernames || brandAgentUsernames.has(username))
      .map(([username, name]) => ({ username, name })),
  });
}
