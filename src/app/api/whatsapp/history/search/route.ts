import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canReadSupport } from "@/lib/session";
import { isSupportInstance, isSupportTeam, SUPPORT_INSTANCE, SUPPORT_TEAM } from "@/lib/whatsapp-support";
import { filterPhonesOwnedByAgent } from "@/lib/customer-owners-db";
import { isInboxManager } from "@/lib/whatsapp-message-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getSupabaseAdmin() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type MessageRow = {
  id: string;
  customer_phone: string | null;
  body: string | null;
  created_at: string | null;
  direction: string | null;
  wa_message_id: string | null;
  instance: string | null;
};

type SearchHit = {
  phone: string;
  customer_name: string | null;
  line_brand: string | null;
  instance: string | null;
  snippet: string;
  direction: string | null;
  matched_at: string | null;
  count: number;
  /** The newest matching message, so the chat can open on it. */
  message_id: string;
  wa_message_id: string | null;
};

/** LIKE treats % and _ as wildcards; a customer typing "50%" means the characters. */
function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** The words around the match, the way WhatsApp's search shows a line of context. */
function snippetAround(body: string, q: string): string {
  const flat = body.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return flat.slice(0, 140);
  const start = Math.max(0, at - 40);
  const end = Math.min(flat.length, at + q.length + 90);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

/**
 * GET /api/whatsapp/history/search?q=...[&scope=birdie_support]
 *
 * WhatsApp-style search: a word inside the BODY of the stored messages, answered
 * as the conversations it appears in (newest match first) with the words around
 * it and a per-chat count.
 *
 * Scoped exactly like the inbox the caller can open (2026-11-22; it used to be
 * reachable from the monitor's page only, and answered every caller with every
 * chat):
 *   - the support workspace, or a support agent: the support line only;
 *   - a manager, and the campaign monitor: everything except the support line,
 *     unless they may read support;
 *   - an agent: only the customers they own.
 */
export async function GET(req: NextRequest) {
  try {
    const session = readSession(req);
    if (!session?.u) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
    if (q.length < 2) {
      return NextResponse.json({ ok: false, error: "q must be at least 2 characters" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json({ ok: false, error: "supabase env missing" }, { status: 500 });
    }

    const supportAllowed = canReadSupport(session);
    const supportMember = isSupportTeam(session.t);
    const askedSupport = String(url.searchParams.get("scope") || "").toLowerCase() === SUPPORT_TEAM;
    const supportOnly = supportAllowed && (askedSupport || supportMember);
    const isMonitor =
      String(session.ar || "").toLowerCase() === "monitor" ||
      String(session.t || "").toLowerCase() === "campaign_monitor";
    const ownerOnly = !supportOnly && !isMonitor && !isInboxManager(session);

    // Newest matches first. An agent's own matches can sit behind everybody
    // else's newest ones, so their window is wider before the ownership filter.
    let query = supabase
      .from("whatsapp_messages")
      .select("id, customer_phone, body, created_at, direction, wa_message_id, instance:raw_payload->>instance")
      .ilike("body", `%${escapeLike(q)}%`)
      .order("created_at", { ascending: false })
      .limit(ownerOnly ? 1500 : 600);
    if (supportOnly) query = query.eq("raw_payload->>instance", SUPPORT_INSTANCE);

    const { data, error } = await query;
    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    let rows = ((data || []) as unknown as MessageRow[]).filter((m) => {
      if (!m.customer_phone || !m.body) return false;
      // Same partition rule as the thread route: hide support unless allowed.
      return supportOnly || supportAllowed ? true : !isSupportInstance(m.instance);
    });

    if (ownerOnly && rows.length) {
      const owned = await filterPhonesOwnedByAgent(
        String(session.u),
        Array.from(new Set(rows.map((r) => String(r.customer_phone)))),
      );
      rows = rows.filter((r) => owned.has(String(r.customer_phone)));
    }

    // Group by phone: keep the newest match as the snippet, tally the rest.
    const byPhone = new Map<string, SearchHit>();
    for (const m of rows) {
      const phone = m.customer_phone as string;
      const existing = byPhone.get(phone);
      if (existing) {
        existing.count += 1;
        continue;
      }
      byPhone.set(phone, {
        phone,
        customer_name: null,
        line_brand: null,
        instance: m.instance,
        snippet: snippetAround(m.body as string, q),
        direction: m.direction,
        matched_at: m.created_at,
        count: 1,
        message_id: m.id,
        wa_message_id: m.wa_message_id,
      });
    }

    const hits = [...byPhone.values()]
      .sort((a, b) => new Date(b.matched_at || 0).getTime() - new Date(a.matched_at || 0).getTime())
      .slice(0, 60);

    // The customer's name from their conversation row. (This used to ask for a
    // `line_brand` column the table does not have, so no hit ever got a name.)
    if (hits.length) {
      const { data: convs } = await supabase
        .from("whatsapp_conversations")
        .select("customer_phone, customer_name, instance")
        .in("customer_phone", hits.map((h) => h.phone));
      const names = new Map<string, string>();
      for (const c of (convs || []) as { customer_phone: string; customer_name: string | null; instance: string | null }[]) {
        if (!c.customer_name) continue;
        // On the support line, the name on the support row wins.
        if (names.has(c.customer_phone) && !(supportOnly && isSupportInstance(c.instance))) continue;
        names.set(c.customer_phone, c.customer_name);
      }
      for (const h of hits) h.customer_name = names.get(h.phone) ?? null;
    }

    return NextResponse.json({ ok: true, query: q, results: hits });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "search failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
