import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeWhatsAppPhone } from "@/lib/whatsappPhoneUtils";

/**
 * Anti-ban cooldown for COLD numbers only. After a message goes out to a customer
 * who has never replied (e.g. right after the automatic after-call message), the
 * agent must wait 1 hour before sending another. The moment the customer replies
 * even once it's a live conversation → NO cooldown at all. Applies to every brand
 * and every user (agents + the CRM manager). Enforced server-side.
 */
export const SEND_COOLDOWN_MS = 60 * 60 * 1000; // 1 hour

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export type CooldownResult = {
  allowed: boolean;
  remainingMs: number;
  remainingMinutes: number;
};

const ALLOW: CooldownResult = { allowed: true, remainingMs: 0, remainingMinutes: 0 };

export async function checkSendCooldown(phoneInput: string): Promise<CooldownResult> {
  const phone = normalizeWhatsAppPhone(String(phoneInput || ""));
  if (!phone) return ALLOW;

  const supabase = admin();
  if (!supabase) return ALLOW; // fail open — never block on infra error

  try {
    // Last message WE sent to this customer.
    const { data: outRows } = await supabase
      .from("whatsapp_messages")
      .select("created_at")
      .eq("customer_phone", phone)
      .eq("direction", "outbound")
      .order("created_at", { ascending: false })
      .limit(1);
    const lastOut = outRows?.[0]?.created_at ? new Date(String(outRows[0].created_at)).getTime() : 0;
    if (!lastOut) return ALLOW; // never messaged → allowed

    // Last message the CUSTOMER sent us.
    const { data: inRows } = await supabase
      .from("whatsapp_messages")
      .select("created_at")
      .eq("customer_phone", phone)
      .in("direction", ["inbound", "Inbound", "INBOUND", "incoming", "Incoming"])
      .order("created_at", { ascending: false })
      .limit(1);
    const lastIn = inRows?.[0]?.created_at ? new Date(String(inRows[0].created_at)).getTime() : 0;

    // The customer has replied at least once → it's a live conversation, never
    // block (cooldown only guards cold, never-answered numbers after the auto msg).
    if (lastIn > 0) return ALLOW;

    const elapsed = Date.now() - lastOut;
    if (elapsed < SEND_COOLDOWN_MS) {
      const remainingMs = SEND_COOLDOWN_MS - elapsed;
      return {
        allowed: false,
        remainingMs,
        remainingMinutes: Math.max(1, Math.ceil(remainingMs / 60000)),
      };
    }
    return ALLOW;
  } catch (error) {
    console.warn("[send-cooldown] check failed, allowing:", error);
    return ALLOW;
  }
}

/** Arabic message for a blocked send. */
export function cooldownMessage(remainingMinutes: number): string {
  return `⏳ لازم تستنى ${remainingMinutes} دقيقة قبل ما تبعت رسالة تانية لنفس العميل (حماية من الحظر). لو العميل رد، تقدر تبعت على طول.`;
}
