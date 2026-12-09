import { NextRequest, NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { readSession, isReadOnlyMonitor, canManageCallCenter } from "@/lib/session";
import { selectAllPages } from "@/lib/supabase-chunk";
import { evolutionLineAgents } from "@/lib/whatsapp-evolution-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Same instance-based brand split as /api/campaign/analytics — see the note
 *  there. line_brand can't tell Melsya/Mismon/Iboria apart reliably. */
const INSTANCE_BRANDS: Record<string, string> = {
  melsya: "melsya_2",
  mismon: "mismon",
  iboria: "iboria",
};

type OwnerRow = { customer_phone: string; owner_username: string | null; owner_name: string | null; customer_name: string | null; line_brand: string | null };

function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

/**
 * GET /api/campaign/support-search?from&to&q&brand&agent
 *
 * Count the INBOUND messages that mention a keyword (default: a support term) among
 * the campaign pool's own customers — so a manager/monitor sees how many of THEIR
 * leads are asking for technical support, and can narrow by any word. Scoped to the
 * sales/moderation pool exactly like /analytics, so the private support line never
 * leaks here. Returns the message count, distinct customers, and a small sample.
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
  // Strip LIKE wildcards so the term is matched literally; keep it short.
  const q = String(p.get("q") || "").replace(/[%_\\]/g, "").trim().slice(0, 50);
  if (!from || !to) return NextResponse.json({ ok: false, error: "from and to are required" }, { status: 400 });
  if (q.length < 2) return NextResponse.json({ ok: false, error: "q must be at least 2 characters" }, { status: 400 });
  const fromIso = `${from}T00:00:00.000Z`;
  const toIso = `${to}T23:59:59.999Z`;

  // ---- Eligible pool (same rule as /analytics) ----
  const { data: pool } = await supabase
    .from("call_center_agents")
    .select("username, team, brand, role, status")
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
  let eligibleUsernames = eligible.map((a) => String((a as { username: string }).username).toLowerCase());
  if (INSTANCE_BRANDS[brandFilter]) {
    const lineAgents = new Set((evolutionLineAgents(INSTANCE_BRANDS[brandFilter]) || []).map((u) => u.toLowerCase()));
    if (lineAgents.size) eligibleUsernames = eligibleUsernames.filter((u) => lineAgents.has(u));
  }
  if (agentFilter !== "all") eligibleUsernames = eligibleUsernames.filter((u) => u === agentFilter);
  if (!eligibleUsernames.length) {
    return NextResponse.json({ ok: true, q, range: { from, to }, messageCount: 0, customerCount: 0, sample: [] });
  }

  // ---- Owner map for the pool (normalise phones in-app, like /analytics) ----
  const ownersRaw: OwnerRow[] = [];
  for (const c of chunk(eligibleUsernames, 100)) {
    const { data } = await selectAllPages<OwnerRow>((f, t) =>
      supabase
        .from("customer_owners")
        .select("customer_phone, owner_username, owner_name, customer_name, line_brand")
        .in("owner_username", c)
        .range(f, t),
    );
    for (const o of (data || []) as OwnerRow[]) ownersRaw.push(o);
  }

  // Melsya/Mismon/Iboria share a brand/team for CRM routing, so line_brand
  // can't tell them apart — trust the conversation's actual instance instead.
  const instanceByPhone = new Map<string, string>();
  if (INSTANCE_BRANDS[brandFilter] && ownersRaw.length) {
    const phones = ownersRaw.map((o) => normalizeWhatsAppPhone(String(o.customer_phone || "")));
    for (const c of chunk(phones, 150)) {
      const { data } = await selectAllPages<{ customer_phone: string; instance: string | null }>((f, t) =>
        supabase.from("whatsapp_conversations").select("customer_phone, instance").in("customer_phone", c).range(f, t),
      );
      for (const row of data || []) {
        instanceByPhone.set(normalizeWhatsAppPhone(String(row.customer_phone || "")), String(row.instance || "").toLowerCase());
      }
    }
  }

  const ownerByPhone = new Map<string, OwnerRow>();
  for (const o of ownersRaw) {
    const phone = normalizeWhatsAppPhone(String(o.customer_phone || ""));
    if (INSTANCE_BRANDS[brandFilter]) {
      if (instanceByPhone.get(phone) !== INSTANCE_BRANDS[brandFilter]) continue;
    } else if (brandFilter !== "all" && String(o.line_brand || "").toLowerCase() !== brandFilter) {
      continue;
    }
    ownerByPhone.set(phone, o);
  }

  // ---- Matching inbound messages (keyword-bounded) ----
  const LIMIT = 4000;
  const { data: msgs } = await supabase
    .from("whatsapp_messages")
    .select("customer_phone, body, created_at")
    .eq("direction", "inbound")
    .gte("created_at", fromIso)
    .lte("created_at", toIso)
    .ilike("body", `%${q}%`)
    .order("created_at", { ascending: false })
    .limit(LIMIT);

  const rows = (msgs || []) as Array<{ customer_phone: string; body: string | null; created_at: string }>;
  const capped = rows.length >= LIMIT;

  // Keep only messages from customers this pool owns (privacy + relevance).
  let messageCount = 0;
  const custSet = new Set<string>();
  const sample: Array<{ phone: string; name: string; owner: string; snippet: string; at: string }> = [];
  const seen = new Set<string>();
  for (const m of rows) {
    const ph = normalizeWhatsAppPhone(String(m.customer_phone || ""));
    const owner = ownerByPhone.get(ph);
    if (!owner) continue;
    messageCount++;
    custSet.add(ph);
    if (!seen.has(ph) && sample.length < 40) {
      seen.add(ph);
      sample.push({
        phone: ph,
        name: owner.customer_name || owner.owner_name || ph,
        owner: owner.owner_name || "",
        snippet: String(m.body || "").slice(0, 140),
        at: m.created_at,
      });
    }
  }

  return NextResponse.json({
    ok: true,
    q,
    range: { from, to },
    messageCount,
    customerCount: custSet.size,
    capped,
    sample,
  });
}
