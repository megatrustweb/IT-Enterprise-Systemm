import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { readSession, canManageCallCenter } from "@/lib/session";

// The audience is the recipient list for a blast; same audience as the launcher
// (/api/whatsapp/campaign, H2): call-center management + the one monitor (Toqa)
// the Campaigns page is opened for. A plain agent cannot pull customer lists here.
const CAMPAIGN_EXCEPTIONS = new Set(["m_44077"]);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/whatsapp/campaign/audience  { brand, channels: string[] }
 *
 * Pull a ready-made campaign audience straight from the owned-customer table,
 * so an operator never pastes numbers by hand. Scoped to one brand's line
 * (line_brand), and filtered by the SOURCE channel a lead first arrived on.
 *
 * channels (any combination; "all" or empty = everyone on the brand):
 *   whatsapp  → arrived on WhatsApp directly (source_platform is null/unknown —
 *               NOT one of the social sources below). This is the big bucket of
 *               the old WhatsApp-main + respond.io history.
 *   instagram | facebook | snapchat → arrived from that social source.
 *
 * Returns { count, phones:[{phone,name}] }. The cost is computed separately by
 * /estimate from these phones; launch posts them as recipients. Session-gated by
 * the middleware floor; re-checked here.
 */
const SOCIAL = new Set(["instagram", "facebook", "snapchat"]);

export async function POST(req: NextRequest) {
  const session = readSession(req);
  if (!session?.u) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!canManageCallCenter(session) && !CAMPAIGN_EXCEPTIONS.has(String(session.u).toLowerCase())) {
    return NextResponse.json({ ok: false, error: "forbidden", message: "الحملات لإدارة الكول سنتر بس." }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { brand?: string; channels?: string[] } | null;
  const brand = String(body?.brand || "birdie").trim().toLowerCase();
  const channels = (Array.isArray(body?.channels) ? body!.channels : []).map((c) => String(c).toLowerCase());
  const wantAll = !channels.length || channels.includes("all");
  const wantWhatsapp = channels.includes("whatsapp");
  const wantSocial = [...SOCIAL].filter((s) => channels.includes(s));

  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return NextResponse.json({ ok: false, error: "supabase not configured" }, { status: 500 });
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // Read every owned customer on this brand's line, paged (Supabase caps ~1000/req).
  const seen = new Set<string>();
  const phones: Array<{ phone: string; name: string }> = [];
  const perChannel: Record<string, number> = { whatsapp: 0, instagram: 0, facebook: 0, snapchat: 0 };
  const PAGE = 1000;
  for (let from = 0; from < 100_000; from += PAGE) {
    const { data, error } = await supabase
      .from("customer_owners")
      .select("customer_phone, customer_name, source_platform")
      .eq("line_brand", brand)
      .range(from, from + PAGE - 1);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 502 });
    if (!data?.length) break;
    for (const r of data as Array<{ customer_phone: string; customer_name: string | null; source_platform: string | null }>) {
      const sp = String(r.source_platform || "").toLowerCase();
      const bucket = SOCIAL.has(sp) ? sp : "whatsapp";
      perChannel[bucket] = (perChannel[bucket] || 0) + 1;
      const keep = wantAll || (wantWhatsapp && bucket === "whatsapp") || wantSocial.includes(sp);
      if (!keep) continue;
      const p = String(r.customer_phone || "").trim();
      if (!p || seen.has(p)) continue;
      seen.add(p);
      phones.push({ phone: p, name: String(r.customer_name || "").trim() });
    }
    if (data.length < PAGE) break;
  }

  return NextResponse.json({ ok: true, brand, count: phones.length, perChannel, phones });
}
