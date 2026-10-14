import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { selectInChunks } from "@/lib/supabase-chunk";

/**
 * Opt-in gate — the single biggest anti-ban lever.
 * A number is safe to message only if it has ALREADY messaged us (inbound).
 * Cold sends to people who never contacted us trigger spam reports → bans.
 *
 * Levels:
 *   window  — inbound within the last 24h (freeform is naturally fine)
 *   inbound — has messaged us before (opted in)
 *   none    — never messaged us (COLD) → blocked for campaigns
 */

export type OptInLevel = "window" | "inbound" | "none";

export type OptInStatus = {
  phone: string;
  level: OptInLevel;
  lastInboundAt: string | null;
  allowedForCampaign: boolean;
};

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function levelFrom(lastInboundAt: string | null): OptInLevel {
  if (!lastInboundAt) return "none";
  const within24h = Date.now() - new Date(lastInboundAt).getTime() <= 24 * 60 * 60 * 1000;
  return within24h ? "window" : "inbound";
}

/** Opt-in status for a single phone. */
export async function getOptInStatus(phoneInput: string): Promise<OptInStatus> {
  const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
  const supabase = getSupabaseAdmin();
  if (!supabase || !phone) {
    return { phone, level: "none", lastInboundAt: null, allowedForCampaign: false };
  }

  const { data } = await supabase
    .from("whatsapp_messages")
    .select("created_at")
    .eq("customer_phone", phone)
    .eq("direction", "inbound")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const lastInboundAt = data?.created_at ?? null;
  const level = levelFrom(lastInboundAt);
  return { phone, level, lastInboundAt, allowedForCampaign: level !== "none" };
}

/** Opt-in status for many phones at once (for pre-filtering a campaign list). */
export async function getOptInStatusBatch(phonesInput: string[]): Promise<OptInStatus[]> {
  const phones = Array.from(
    new Set(phonesInput.map((p) => normalizeWhatsAppPhone(String(p || ""))).filter(Boolean)),
  );
  const supabase = getSupabaseAdmin();
  if (!supabase || !phones.length) {
    return phones.map((phone) => ({ phone, level: "none", lastInboundAt: null, allowedForCampaign: false }));
  }

  // A campaign can carry thousands of numbers. Unbatched, the request is refused
  // before it runs and every recipient reads as "never messaged us" — which is the
  // answer that decides whether a campaign may send to them at all.
  const { data } = await selectInChunks<{ customer_phone: string; created_at: string }>(
    phones,
    (chunk) =>
      supabase
        .from("whatsapp_messages")
        .select("customer_phone, created_at")
        .in("customer_phone", chunk)
        .eq("direction", "inbound")
        .order("created_at", { ascending: false }),
  );

  const latest = new Map<string, string>();
  for (const row of data || []) {
    const p = String(row.customer_phone || "");
    if (!latest.has(p)) latest.set(p, row.created_at as string); // first = newest (ordered desc)
  }

  return phones.map((phone) => {
    const lastInboundAt = latest.get(phone) ?? null;
    const level = levelFrom(lastInboundAt);
    return { phone, level, lastInboundAt, allowedForCampaign: level !== "none" };
  });
}
