import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

/**
 * Campaign cost estimation — grounded in how Meta actually bills WhatsApp (2025):
 *  • A reply to a customer who messaged you in the last 24h is a FREE service
 *    message  → "existing / warm" recipients cost ~nothing.
 *  • A cold/new number needs an approved MARKETING template, billed PER MESSAGE
 *    at Meta's per-market rate  → "new" recipients carry the cost.
 * We price in USD (Meta's currency) then convert to EGP/SAR with a daily FX rate.
 */

const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Brand → Meta market (billing country). Products are KSA; Sanad is Egypt. */
export function marketForBrand(brand: string | null | undefined): "SA" | "EG" {
  const b = String(brand || "").toLowerCase();
  if (b === "sanad") return "EG";
  return "SA"; // birdie / melsya
}

export type FxRates = { usdEgp: number; usdSar: number; day: string };

/** Today's USD→EGP / USD→SAR, cached once per day; fetched live on first use. */
export async function getFxRates(): Promise<FxRates> {
  const supabase = admin();
  const day = new Date().toISOString().slice(0, 10);
  const fallback: FxRates = { usdEgp: 49, usdSar: 3.75, day };
  if (!supabase) return fallback;

  const { data: row } = await supabase.from("fx_rates").select("usd_egp, usd_sar").eq("day", day).maybeSingle();
  if (row) return { usdEgp: Number((row as { usd_egp: number }).usd_egp), usdSar: Number((row as { usd_sar: number }).usd_sar), day };

  // Fetch once for today (free, no key). SAR is pegged (~3.75) so a fallback is safe.
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(8000) });
    const j = (await res.json()) as { rates?: Record<string, number> };
    const usdEgp = Number(j?.rates?.EGP) || fallback.usdEgp;
    const usdSar = Number(j?.rates?.SAR) || fallback.usdSar;
    await supabase.from("fx_rates").upsert({ day, usd_egp: usdEgp, usd_sar: usdSar }, { onConflict: "day" });
    return { usdEgp, usdSar, day };
  } catch {
    return fallback;
  }
}

/** Meta marketing per-message rate (USD) for a brand's market. */
export async function getMarketingRateUsd(brand: string | null): Promise<number> {
  const supabase = admin();
  const market = marketForBrand(brand);
  if (!supabase) return market === "EG" ? 0.1073 : 0.0384;
  const { data } = await supabase.from("campaign_pricing").select("marketing_usd").eq("market", market).maybeSingle();
  return Number((data as { marketing_usd?: number } | null)?.marketing_usd ?? (market === "EG" ? 0.1073 : 0.0384));
}

export type CampaignEstimate = {
  total: number;
  newCount: number;      // billed (marketing template)
  existingCount: number; // free (open 24h session)
  rateUsd: number;
  market: "SA" | "EG";
  costUsd: number;
  costEgp: number;
  costSar: number;
  fx: FxRates;
};

/**
 * Split recipients into free (open 24h window) vs billable (new), and price it.
 * `strategy`: "template_all" prices EVERY recipient as marketing (safest upper
 * bound); "session_first" (default) prices only the new ones.
 */
export async function estimateCampaign(opts: {
  brand: string | null;
  phones: string[];
  strategy?: "session_first" | "template_all";
}): Promise<CampaignEstimate> {
  const supabase = admin();
  const market = marketForBrand(opts.brand);
  const [rateUsd, fx] = await Promise.all([getMarketingRateUsd(opts.brand), getFxRates()]);

  const uniq = Array.from(new Set(opts.phones.map((p) => normalizeWhatsAppPhone(p) || String(p).replace(/\D/g, "")).filter(Boolean)));
  const total = uniq.length;

  let existingCount = 0;
  if (supabase && total && opts.strategy !== "template_all") {
    // Warm = an inbound message from that number within the last 24h (open session).
    const since = new Date(Date.now() - SESSION_WINDOW_MS).toISOString();
    // Query in chunks to keep the IN() list sane.
    for (let i = 0; i < uniq.length; i += 300) {
      const chunk = uniq.slice(i, i + 300);
      const { data } = await supabase
        .from("whatsapp_messages")
        .select("customer_phone")
        .in("customer_phone", chunk)
        .eq("direction", "inbound")
        .gt("created_at", since);
      const warm = new Set((data || []).map((r) => String((r as { customer_phone: string }).customer_phone)));
      existingCount += chunk.filter((p) => warm.has(p)).length;
    }
  }
  const newCount = Math.max(0, total - existingCount);
  const billable = opts.strategy === "template_all" ? total : newCount;
  const costUsd = +(billable * rateUsd).toFixed(2);

  return {
    total,
    newCount,
    existingCount,
    rateUsd,
    market,
    costUsd,
    costEgp: +(costUsd * fx.usdEgp).toFixed(2),
    costSar: +(costUsd * fx.usdSar).toFixed(2),
    fx,
  };
}
