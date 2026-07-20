import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  extractLidFromWaMessageId,
  normalizeWhatsAppPhone,
} from "@/lib/whatsappPhoneUtils";

export type WhatsAppLidMappingRow = {
  id: string;
  lid: string;
  lid_chat_id: string | null;
  customer_phone: string;
  chat_id: string | null;
  conversation_id: string | null;
  lead_id: string | null;
  call_id: string | null;
  agent_id: string | null;
  wa_message_id: string | null;
  created_at: string;
  updated_at: string;
};

export type SaveLidMappingInput = {
  lid: string;
  customer_phone: string;
  lid_chat_id?: string | null;
  chat_id?: string | null;
  conversation_id?: string | null;
  lead_id?: string | null;
  call_id?: string | null;
  agent_id?: string | null;
  wa_message_id?: string | null;
};

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return null;
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function lidDigitsFromJid(jid: string | null | undefined) {
  if (!jid) return null;
  const trimmed = String(jid).trim();
  if (trimmed.endsWith("@lid")) {
    return trimmed.replace(/@lid$/i, "").replace(/\D/g, "") || null;
  }
  return extractLidFromWaMessageId(trimmed);
}

export async function saveWhatsAppLidMapping(input: SaveLidMappingInput) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      data: null,
      error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured on the server" },
    };
  }

  const lid = String(input.lid || "").replace(/\D/g, "");
  const customerPhone =
    normalizeWhatsAppPhone(input.customer_phone) || String(input.customer_phone || "").trim();

  if (!lid || !customerPhone) {
    return { data: null, error: { message: "lid and customer_phone are required" } };
  }

  const row = {
    lid,
    lid_chat_id: input.lid_chat_id ?? `${lid}@lid`,
    customer_phone: customerPhone,
    chat_id: input.chat_id ?? `${customerPhone.replace(/\D/g, "")}@c.us`,
    conversation_id: input.conversation_id ?? null,
    lead_id: input.lead_id ?? null,
    call_id: input.call_id ?? null,
    agent_id: input.agent_id ?? null,
    wa_message_id: input.wa_message_id ?? null,
    updated_at: new Date().toISOString(),
  };

  return supabase
    .from("whatsapp_lid_mappings")
    .upsert(row, { onConflict: "lid" })
    .select("*")
    .single();
}

export async function resolveCustomerPhoneFromLid(lidOrJid: string) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { data: null, error: { message: "SUPABASE_SERVICE_ROLE_KEY is not configured" } };
  }

  const lid = String(lidOrJid || "").replace(/@lid$/i, "").replace(/\D/g, "");
  if (!lid) {
    return { data: null, error: { message: "Invalid LID" } };
  }

  const { data, error } = await supabase
    .from("whatsapp_lid_mappings")
    .select("*")
    .eq("lid", lid)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return { data: data as WhatsAppLidMappingRow | null, error };
}

export async function loadLidToPhoneMap(limit = 500) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { map: {} as Record<string, string>, conversationByLid: {} as Record<string, string> };
  }

  const { data } = await supabase
    .from("whatsapp_lid_mappings")
    .select("lid, customer_phone, conversation_id")
    .order("updated_at", { ascending: false })
    .limit(limit);

  const map: Record<string, string> = {};
  const conversationByLid: Record<string, string> = {};

  for (const row of data || []) {
    const lid = String(row.lid || "").replace(/\D/g, "");
    const phone = normalizeWhatsAppPhone(String(row.customer_phone || ""));
    if (!lid || !phone) continue;
    map[lid] = phone;
    if (row.conversation_id) {
      conversationByLid[lid] = String(row.conversation_id);
    }
  }

  return { map, conversationByLid };
}

export async function saveLidMappingFromOutboundMessage(params: {
  customer_phone: string;
  wa_message_id?: string | null;
  conversation_id?: string | null;
  lead_id?: string | null;
  call_id?: string | null;
  agent_id?: string | null;
}) {
  const lid = lidDigitsFromJid(params.wa_message_id);
  if (!lid) return { data: null, error: null };

  return saveWhatsAppLidMapping({
    lid,
    customer_phone: params.customer_phone,
    conversation_id: params.conversation_id ?? null,
    lead_id: params.lead_id ?? null,
    call_id: params.call_id ?? null,
    agent_id: params.agent_id ?? null,
    wa_message_id: params.wa_message_id ?? null,
  });
}
