import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";
import { getAgentByUsername } from "@/lib/call-center-agents-db";

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Auto-catch: when an AGENT messages a customer, register that customer under the
 * agent (ownership) — but ONLY if the customer has no owner yet. Never steals a
 * customer already owned by another agent.
 */
export async function autoCatchOwner(
  phoneInput: string,
  agentUsername: string | null | undefined,
  agentName?: string | null,
): Promise<{ caught: boolean; owner: string | null }> {
  const username = String(agentUsername || "").trim().toLowerCase();
  const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
  if (!username || !phone) return { caught: false, owner: null };

  // Only real registered agents catch (skip admin / "campaign" / unknown senders).
  const { data: agent } = await getAgentByUsername(username);
  if (!agent) return { caught: false, owner: null };

  const supabase = admin();
  if (!supabase) return { caught: false, owner: null };

  const { data: existing } = await supabase
    .from("customer_owners")
    .select("owner_username")
    .eq("customer_phone", phone)
    .maybeSingle();

  // Already owned by someone -> leave it.
  if (existing?.owner_username) {
    return { caught: false, owner: existing.owner_username };
  }

  const nowIso = new Date().toISOString();
  await supabase.from("customer_owners").upsert(
    {
      customer_phone: phone,
      owner_username: agent.username,
      owner_name: agent.display_name,
      line_brand: agent.brand ?? null,
      assigned_by: agent.username,
      first_contact_at: nowIso,
      updated_at: nowIso,
    },
    { onConflict: "customer_phone" },
  );

  return { caught: true, owner: agent.username };
}
