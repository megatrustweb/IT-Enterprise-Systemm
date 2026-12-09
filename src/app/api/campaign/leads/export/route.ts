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
function chunk<T>(a: T[], n: number): T[][] {
  const o: T[][] = [];
  for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n));
  return o;
}
function csvCell(v: unknown): string {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const platformLabel: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", snapchat: "Snapchat" };

/** Same instance-based brand split as /api/campaign/analytics — see the note
 *  there. line_brand can't tell Melsya/Mismon/Iboria apart reliably. */
const INSTANCE_BRANDS: Record<string, string> = {
  melsya: "melsya_2",
  mismon: "mismon",
  iboria: "iboria",
};

/**
 * GET /api/campaign/leads/export?from=&to=&agent=&brand=  → CSV (Excel) of every lead
 * (name, number, status, source platform, agent, date) in the campaign pool for the
 * chosen filters. Same scope + auth as the analytics endpoint.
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
  const isAr = String(p.get("lang") || "ar").toLowerCase() !== "en";
  if (!from || !to) return NextResponse.json({ ok: false, error: "from and to are required" }, { status: 400 });
  const fromIso = `${from}T00:00:00.000Z`;
  const toIso = `${to}T23:59:59.999Z`;

  const { data: pool } = await supabase
    .from("call_center_agents")
    .select("username, display_name, team, brand, role, status")
    .in("team", ["moderation", "call_center"]);
  const nameByUser = new Map<string, string>();
  let eligibleUsernames: string[] = [];
  for (const a of pool || []) {
    const role = String((a as { role?: string }).role || "").toLowerCase();
    const status = String((a as { status?: string }).status || "active").toLowerCase();
    if (role === "manager" || status === "inactive") continue;
    const team = (a as { team?: string }).team;
    const brand = String((a as { brand?: string }).brand || "").toLowerCase();
    if (team === "call_center" && !["birdie", "melsya"].includes(brand)) continue;
    const u = String((a as { username: string }).username).toLowerCase();
    nameByUser.set(u, String((a as { display_name?: string }).display_name || u));
    eligibleUsernames.push(u);
  }
  if (INSTANCE_BRANDS[brandFilter]) {
    const lineAgents = new Set((evolutionLineAgents(INSTANCE_BRANDS[brandFilter]) || []).map((u) => u.toLowerCase()));
    if (lineAgents.size) eligibleUsernames = eligibleUsernames.filter((u) => lineAgents.has(u));
  }
  if (agentFilter !== "all") eligibleUsernames = eligibleUsernames.filter((u) => u === agentFilter);

  type OwnerRow = {
    customer_phone: string; owner_username: string | null; line_brand: string | null;
    customer_name: string | null; hot_lead: boolean | null; has_sale: boolean | null; source_platform: string | null;
  };
  const ownersRaw: OwnerRow[] = [];
  for (const c of chunk(eligibleUsernames, 100)) {
    if (!c.length) continue;
    // Paged: PostgREST stops a plain select at 1,000 rows without reporting it, and
    // this pool owns more. An export that silently drops the customers past that
    // line is worse than one that fails — it looks like the whole book.
    const { data, error } = await selectAllPages<OwnerRow>((from, to) =>
      supabase
        .from("customer_owners")
        .select("customer_phone, owner_username, line_brand, customer_name, hot_lead, has_sale, source_platform")
        .in("owner_username", c)
        .range(from, to),
    );
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    for (const o of (data || []) as OwnerRow[]) ownersRaw.push(o);
  }

  // Melsya/Mismon/Iboria share a brand/team for CRM routing, so line_brand
  // can't tell them apart — trust the conversation's actual instance instead.
  const instanceByPhone = new Map<string, string>();
  if (INSTANCE_BRANDS[brandFilter] && ownersRaw.length) {
    const phones = ownersRaw.map((o) => normalizeWhatsAppPhone(String(o.customer_phone || "")));
    for (const c of chunk(phones, 150)) {
      const { data } = await selectAllPages<{ customer_phone: string; instance: string | null }>((from, to) =>
        supabase.from("whatsapp_conversations").select("customer_phone, instance").in("customer_phone", c).range(from, to),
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
  const ownedPhones = Array.from(ownerByPhone.keys());

  // First inbound per customer within the range → the lead date + range filter.
  const firstInByPhone = new Map<string, string>();
  for (const c of chunk(ownedPhones, 120)) {
    if (!c.length) continue;
    const { data, error } = await selectAllPages<{ customer_phone: string; created_at: string }>((from, to) =>
      supabase
        .from("whatsapp_messages")
        .select("customer_phone, created_at")
        .eq("direction", "inbound")
        .in("customer_phone", c)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    );
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    for (const m of (data || []) as { customer_phone: string; created_at: string }[]) {
      const phone = normalizeWhatsAppPhone(String(m.customer_phone || ""));
      if (!firstInByPhone.has(phone)) firstInByPhone.set(phone, m.created_at);
    }
  }

  const header = isAr
    ? ["الاسم", "الرقم", "الحالة", "المصدر", "الموظف", "التاريخ"]
    : ["Name", "Number", "Status", "Source", "Agent", "Date"];
  const rows: string[] = [header.map(csvCell).join(",")];
  const leads = Array.from(firstInByPhone.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  for (const [phone, when] of leads) {
    const o = ownerByPhone.get(phone);
    if (!o) continue;
    const statusLabel = o.has_sale
      ? isAr ? "بيع" : "Sale"
      : o.hot_lead
        ? isAr ? "مهم (Hot)" : "Hot"
        : isAr ? "عادي" : "Regular";
    const plat = platformLabel[String(o.source_platform || "").toLowerCase()] || "—";
    const agent = nameByUser.get(String(o.owner_username || "").toLowerCase()) || o.owner_username || "—";
    rows.push([o.customer_name || "—", phone, statusLabel, plat, agent, when.slice(0, 10)].map(csvCell).join(","));
  }

  // UTF-8 BOM so Excel renders Arabic correctly.
  const csv = "﻿" + rows.join("\r\n");
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="campaign-leads-${from}_to_${to}.csv"`,
    },
  });
}
