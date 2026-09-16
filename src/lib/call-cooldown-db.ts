import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

/**
 * "Don't annoy the customer" cooldown for the sales call centers (NOT Sanad):
 * once an agent has a REAL conversation with a number (answered ≥ 50s), that
 * number can't be dialed again for COOLDOWN_DAYS — unless someone reaches out on
 * WhatsApp in the meantime, which lifts the block (the customer re-engaged).
 */
export const COOLDOWN_DAYS = 7;
const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

/**
 * Our own test numbers — used for call testing, so they must NEVER get a cooldown
 * block. Stored in the same normalized form as call_cooldown.phone (see norm()).
 * They are never recorded and always reported as not-blocked.
 */
const TEST_NUMBERS = new Set<string>([
  "966555676695", // 0555676695 (KSA) — QA/testing line
]);

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function norm(phone: string): string {
  return normalizeWhatsAppPhone(String(phone || "")) || String(phone || "").replace(/\D/g, "");
}

/** Record a productive call (answered ≥ 50s) → starts the cooldown for this number. */
export async function recordCallSuccess(opts: {
  brand: string;
  phone: string;
  agentUsername?: string | null;
  agentName?: string | null;
}): Promise<void> {
  const supabase = admin();
  if (!supabase) return;
  const brand = String(opts.brand || "").toLowerCase();
  const phone = norm(opts.phone);
  if (!brand || brand === "sanad" || !phone) return;
  if (TEST_NUMBERS.has(phone)) return; // never cool-down our test lines
  const nowIso = new Date().toISOString();
  await supabase
    .from("call_cooldown")
    .upsert(
      {
        brand,
        phone,
        agent_username: opts.agentUsername ?? null,
        agent_name: opts.agentName ?? null,
        last_success_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "brand,phone" },
    );
}

export type CooldownStatus = {
  blocked: boolean;
  lastCallAt: string | null;
  allowedAt: string | null;
  agentName: string | null;
  bypassedByWhatsApp?: boolean;
};

/**
 * Is this number under cooldown right now? Blocked when a productive call happened
 * within the last COOLDOWN_DAYS AND no WhatsApp message has been exchanged since
 * (any inbound/outbound WhatsApp after that call lifts the block).
 */
export async function checkCooldown(brand: string, phone: string): Promise<CooldownStatus> {
  const supabase = admin();
  const b = String(brand || "").toLowerCase();
  const p = norm(phone);
  const none: CooldownStatus = { blocked: false, lastCallAt: null, allowedAt: null, agentName: null };
  if (!supabase || !b || b === "sanad" || !p) return none;
  if (TEST_NUMBERS.has(p)) return none; // our test lines are never blocked

  const { data } = await supabase
    .from("call_cooldown")
    .select("last_success_at, agent_name")
    .eq("brand", b)
    .eq("phone", p)
    .maybeSingle();
  const row = data as { last_success_at?: string; agent_name?: string } | null;
  if (!row?.last_success_at) return none;

  const lastMs = new Date(row.last_success_at).getTime();
  const allowedAt = new Date(lastMs + COOLDOWN_MS).toISOString();
  if (Date.now() - lastMs >= COOLDOWN_MS) return none; // cooldown elapsed

  // WhatsApp bypass: any message on this number AFTER the last productive call
  // means the customer re-engaged, so calling is fine again.
  const { count } = await supabase
    .from("whatsapp_messages")
    .select("*", { count: "exact", head: true })
    .eq("customer_phone", p)
    .gt("created_at", row.last_success_at);
  if ((count ?? 0) > 0) {
    return { blocked: false, lastCallAt: row.last_success_at, allowedAt, agentName: row.agent_name ?? null, bypassedByWhatsApp: true };
  }

  return { blocked: true, lastCallAt: row.last_success_at, allowedAt, agentName: row.agent_name ?? null };
}
