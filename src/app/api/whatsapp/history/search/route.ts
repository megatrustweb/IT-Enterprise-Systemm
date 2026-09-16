import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canReadSupport } from "@/lib/session";
import { isSupportInstance } from "@/lib/whatsapp-support";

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
  customer_phone: string | null;
  body: string | null;
  created_at: string | null;
  direction: string | null;
  raw_payload: { instance?: string } | null;
};

type SearchHit = {
  phone: string;
  customer_name: string | null;
  line_brand: string | null;
  snippet: string;
  direction: string | null;
  matched_at: string | null;
  count: number;
};

/**
 * GET /api/whatsapp/history/search?q=...
 * WhatsApp-style global search: finds a keyword inside the BODY of every stored
 * message and returns the conversations it appears in (newest match first), with a
 * short snippet and a per-chat hit count. Read-only and session-scoped; the support
 * wall is applied so non-support viewers never see support chats.
 */
export async function GET(req: NextRequest) {
  try {
    const session = readSession(req);
    if (!session?.u) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }

    const url = new URL(req.url);
    const q = (url.searchParams.get("q") || "").trim();
    if (q.length < 2) {
      return NextResponse.json({ ok: false, error: "q must be at least 2 characters" }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    if (!supabase) {
      return NextResponse.json({ ok: false, error: "supabase env missing" }, { status: 500 });
    }

    const supportAllowed = canReadSupport(session);

    // Pull the newest matching messages; we group them into conversations below.
    const { data, error } = await supabase
      .from("whatsapp_messages")
      .select("customer_phone, body, created_at, direction, raw_payload")
      .ilike("body", `%${q}%`)
      .order("created_at", { ascending: false })
      .limit(600);

    if (error) {
      return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    }

    const rows = ((data || []) as MessageRow[]).filter((m) => {
      if (!m.customer_phone || !m.body) return false;
      const instance = m.raw_payload?.instance ?? null;
      // Same partition rule as the thread route: hide support unless allowed.
      return supportAllowed ? true : !isSupportInstance(instance);
    });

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
        snippet: (m.body as string).slice(0, 140),
        direction: m.direction,
        matched_at: m.created_at,
        count: 1,
      });
    }

    const hits = [...byPhone.values()]
      .sort((a, b) => new Date(b.matched_at || 0).getTime() - new Date(a.matched_at || 0).getTime())
      .slice(0, 60);

    // Enrich with the customer name + line from the conversations table.
    if (hits.length) {
      const phones = hits.map((h) => h.phone);
      const { data: convs } = await supabase
        .from("whatsapp_conversations")
        .select("customer_phone, customer_name, line_brand")
        .in("customer_phone", phones);
      const meta = new Map(
        ((convs || []) as { customer_phone: string; customer_name: string | null; line_brand: string | null }[]).map(
          (c) => [c.customer_phone, c],
        ),
      );
      for (const h of hits) {
        const c = meta.get(h.phone);
        if (c) {
          h.customer_name = c.customer_name;
          h.line_brand = c.line_brand;
        }
      }
    }

    return NextResponse.json({ ok: true, query: q, results: hits });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "search failed";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
