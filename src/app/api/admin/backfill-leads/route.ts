import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";
import { ensureOdooLeadForCall, ensureOdooLeadForWhatsApp } from "@/lib/odoo";
import { EGYPT_CALLS_TABLE, BIRDIE_CALLS_TABLE } from "@/lib/call-center-db";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

/**
 * The raw PBX CDR stores the DIALED string (with the outbound routing prefix):
 * Sanad/Egypt is dialed "8"+01xxxxxxxxx, Birdie/KSA sometimes carried a legacy
 * "200" prefix. Strip that, then normalise to E.164 (201…/9665…) so the lead
 * matches the same number the WhatsApp side stores — no duplicate leads. Returns
 * null for internal/short codes (extensions, feature codes).
 */
function realNumberFromCdr(raw: string, brand: string | null): string | null {
  let n = String(raw || "").replace(/\D/g, "");
  if (n.length < 8) return null; // 3-digit extensions / feature codes
  if (brand === "sanad" && n.startsWith("8")) n = n.slice(1);
  else if (n.startsWith("200") && n.length >= 12) n = n.slice(3);
  n = normalizeWhatsAppPhone(n);
  return n && n.length >= 10 ? n : null;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A backfill can push hundreds of leads to Odoo over JSON-RPC — give it room.
export const maxDuration = 300;

function admin() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type AgentRow = { username: string; display_name: string | null; email: string | null; brand: string | null };

/**
 * POST /api/admin/backfill-leads?agent=<username>   (one agent; recommended)
 * POST /api/admin/backfill-leads?all=1              (every call-center agent)
 *
 * Turns every number ALREADY on an agent's account into a CRM lead on their Odoo
 * page: the numbers they own on WhatsApp (customer_owners) + the numbers they
 * dialed (call logs). Idempotent — reuses the one-lead-per-phone dedup in Odoo,
 * so it is safe to re-run.
 */
export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!canManageCallCenter(session)) {
    return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const supabase = admin();
  if (!supabase) return NextResponse.json({ ok: false, error: "no_supabase" }, { status: 500 });

  const agentParam = req.nextUrl.searchParams.get("agent")?.trim().toLowerCase() || "";
  const all = req.nextUrl.searchParams.get("all") === "1";
  if (!agentParam && !all) {
    return NextResponse.json({ ok: false, error: "pass ?agent=<username> or ?all=1" }, { status: 400 });
  }

  // Which agents to process.
  let agentsQuery = supabase
    .from("call_center_agents")
    .select("username, display_name, email, brand")
    .eq("team", "call_center");
  if (agentParam) agentsQuery = agentsQuery.eq("username", agentParam);
  const { data: agents } = await agentsQuery;
  const roster = (agents || []) as AgentRow[];
  if (!roster.length) return NextResponse.json({ ok: false, error: "no agents matched" }, { status: 404 });

  const results: Array<{ agent: string; brand: string | null; owned: number; calls: number; cdr: number }> = [];

  for (const agent of roster) {
    const uname = String(agent.username || "").toLowerCase();
    const brand = agent.brand ?? null;
    if (!agent.email) {
      results.push({ agent: uname, brand, owned: 0, calls: 0, cdr: 0 });
      continue;
    }

    // 1) WhatsApp numbers registered under this agent (customer_owners).
    const { data: owned } = await supabase
      .from("customer_owners")
      .select("customer_phone, customer_name, owner_name")
      .eq("owner_username", uname);
    const ownedNumbers = new Map<string, string | null>();
    for (const o of owned || []) {
      const p = String((o as { customer_phone?: string }).customer_phone || "").replace(/\D/g, "");
      if (p) ownedNumbers.set(p, (o as { customer_name?: string }).customer_name ?? null);
    }

    // 2) Numbers this agent dialed (the brand's call-log table).
    const callTable = brand === "sanad" ? EGYPT_CALLS_TABLE : BIRDIE_CALLS_TABLE;
    const { data: calls } = await supabase
      .from(callTable)
      .select("phone_number, customer_name")
      .eq("agent_username", uname)
      .limit(5000);
    const calledNumbers = new Map<string, string | null>();
    for (const c of calls || []) {
      const p = String((c as { phone_number?: string }).phone_number || "").replace(/\D/g, "");
      if (p) calledNumbers.set(p, (c as { customer_name?: string }).customer_name ?? null);
    }

    // Push leads. Called numbers use the call hook (adds call counter); the rest of
    // the owned WhatsApp numbers use the WhatsApp hook. Both dedup by phone in Odoo.
    let callCount = 0;
    for (const [phone, name] of calledNumbers) {
      await ensureOdooLeadForCall({
        phone,
        customerName: name,
        brand,
        agentEmail: agent.email,
        agentName: agent.display_name,
        direction: "out",
        notes: "استيراد سجل قديم",
      }).catch(() => null);
      callCount += 1;
    }
    let ownedCount = 0;
    for (const [phone, name] of ownedNumbers) {
      if (calledNumbers.has(phone)) continue; // already handled as a call lead
      await ensureOdooLeadForWhatsApp({
        phone,
        name,
        brand,
        agentEmail: agent.email,
        agentName: agent.display_name,
      }).catch(() => null);
      ownedCount += 1;
    }

    // 3) Raw PBX call history (cc_cdr) — every real number this agent dialed,
    //    normalised to match the WhatsApp/owned numbers so leads never duplicate.
    const { data: cdr } = await supabase
      .from("cc_cdr")
      .select("customer_number, direction, disposition")
      .eq("agent_username", uname)
      .limit(20000);
    const cdrNumbers = new Map<string, { direction: "in" | "out"; disposition: string | null }>();
    for (const r of cdr || []) {
      const real = realNumberFromCdr(String((r as { customer_number?: string }).customer_number || ""), brand);
      if (!real) continue;
      if (cdrNumbers.has(real)) continue;
      const dir = String((r as { direction?: string }).direction || "").toLowerCase() === "in" ? "in" : "out";
      cdrNumbers.set(real, { direction: dir, disposition: (r as { disposition?: string }).disposition ?? null });
    }
    let cdrCount = 0;
    for (const [phone, meta] of cdrNumbers) {
      await ensureOdooLeadForCall({
        phone,
        brand,
        agentEmail: agent.email,
        agentName: agent.display_name,
        direction: meta.direction,
        disposition: meta.disposition,
        notes: "استيراد سجل مكالمات قديم (CDR)",
      }).catch(() => null);
      cdrCount += 1;
    }

    results.push({ agent: uname, brand, owned: ownedCount, calls: callCount, cdr: cdrCount });
  }

  const totals = results.reduce(
    (acc, r) => ({ owned: acc.owned + r.owned, calls: acc.calls + r.calls, cdr: acc.cdr + r.cdr }),
    { owned: 0, calls: 0, cdr: 0 },
  );
  return NextResponse.json({ ok: true, agents: results.length, totals, results });
}
