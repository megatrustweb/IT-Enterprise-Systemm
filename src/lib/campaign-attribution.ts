import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { setOwner } from "@/lib/customer-owners-db";

/**
 * When someone REPLIES to a campaign message, this:
 *  1) tags their conversation with the campaign name (badge in the agent inbox), and
 *  2) if the number has no owner yet, auto-distributes it — round-robin, equally —
 *     across the Moderation team AND the sales Call Center (Birdie/Melsya).
 * Best-effort; never throws (must not break the webhook).
 */
function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function attributeCampaignReply(phoneInput: string): Promise<void> {
  try {
    const supabase = admin();
    if (!supabase) return;
    const phone = normalizeWhatsAppPhone(String(phoneInput || "")) || String(phoneInput || "").replace(/\D/g, "");
    if (!phone) return;

    // Did this number come from a campaign? (its most recent recipient row)
    const { data: recs } = await supabase
      .from("whatsapp_campaign_recipients")
      .select("campaign_id")
      .eq("phone", phone)
      .order("id", { ascending: false })
      .limit(1);
    const campaignId = (recs || [])[0]?.campaign_id;
    if (!campaignId) return;

    const { data: camp } = await supabase.from("whatsapp_campaigns").select("name").eq("id", campaignId).maybeSingle();
    const campaignName = String((camp as { name?: string } | null)?.name || "Campaign");

    // Assign only if unowned — never steal an already-assigned customer.
    const { data: ownerRow } = await supabase
      .from("customer_owners")
      .select("owner_username")
      .eq("customer_phone", phone)
      .maybeSingle();
    const hasOwner = Boolean((ownerRow as { owner_username?: string } | null)?.owner_username);

    if (!hasOwner) {
      const { data: agents } = await supabase
        .from("call_center_agents")
        .select("username, display_name, team, brand, role, status")
        .in("team", ["moderation", "call_center"]);
      const eligible = (agents || [])
        .filter((a) => {
          const role = String((a as { role?: string }).role || "").toLowerCase();
          const status = String((a as { status?: string }).status || "active").toLowerCase();
          if (role === "manager" || status !== "active") return false; // paused = suspended: no new leads
          if ((a as { team?: string }).team === "call_center") {
            return ["birdie", "melsya"].includes(String((a as { brand?: string }).brand || "").toLowerCase());
          }
          return (a as { team?: string }).team === "moderation";
        })
        .sort((a, b) => String((a as { username: string }).username).localeCompare(String((b as { username: string }).username)));

      if (eligible.length) {
        // Same rotation as autoDistributeInbound (customer-owners-db.ts), on the
        // SAME counter ("assigned_by = auto-distribute"). This used to count
        // only "source_campaign IS NOT NULL" — a separate tally from the main
        // webhook's distribution — so the two round-robins advanced at
        // different rates and competed for the same unowned lead: whichever one
        // happened to run (or the other silently failed) decided the agent,
        // which looked like a customer landing on someone nobody expected.
        const { count } = await supabase
          .from("customer_owners")
          .select("*", { count: "exact", head: true })
          .eq("assigned_by", "auto-distribute");
        const idx = (count ?? 0) % eligible.length;
        const agent = eligible[idx] as { username: string };
        const { ok } = await setOwner(phone, agent.username, null);
        if (!ok) {
          console.error(`[attributeCampaignReply] setOwner failed for ${phone} -> ${agent.username}`);
        }
      }
    }

    // Tag the campaign source for the inbox badge.
    await supabase
      .from("customer_owners")
      .update({ source_campaign: campaignName, source_campaign_at: new Date().toISOString() })
      .eq("customer_phone", phone);
  } catch (err) {
    console.error(`[attributeCampaignReply] threw for ${phoneInput}:`, err instanceof Error ? err.message : err);
  }
}
