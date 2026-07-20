import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type CampaignStatus = "running" | "paused" | "done" | "cancelled";

export type Campaign = {
  id: string;
  name: string;
  brand: string | null;
  template: string;
  status: CampaignStatus;
  created_by: string | null;
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  created_at?: string;
};

export type CampaignRecipient = {
  id: string;
  campaign_id: string;
  phone: string;
  variables: Record<string, string>;
  status: "pending" | "sent" | "failed" | "skipped";
};

function admin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function createCampaign(input: {
  name: string;
  brand: string | null;
  template: string;
  createdBy: string | null;
  recipients: Array<{ phone: string; variables?: Record<string, string> }>;
  skippedCount: number;
}): Promise<{ campaign: Campaign | null; error: string | null }> {
  const supabase = admin();
  if (!supabase) return { campaign: null, error: "SUPABASE_SERVICE_ROLE_KEY not configured" };

  const { data: campaign, error } = await supabase
    .from("whatsapp_campaigns")
    .insert({
      name: input.name,
      brand: input.brand,
      template: input.template,
      created_by: input.createdBy,
      total: input.recipients.length,
      skipped: input.skippedCount,
      status: input.recipients.length ? "running" : "done",
    })
    .select("*")
    .single();

  if (error || !campaign) return { campaign: null, error: error?.message || "insert failed" };

  if (input.recipients.length) {
    const rows = input.recipients.map((r) => ({
      campaign_id: campaign.id,
      phone: r.phone,
      variables: r.variables || {},
    }));
    // chunk inserts
    for (let i = 0; i < rows.length; i += 500) {
      await supabase.from("whatsapp_campaign_recipients").insert(rows.slice(i, i + 500));
    }
  }

  return { campaign: campaign as Campaign, error: null };
}

export async function listCampaigns(limit = 30): Promise<Campaign[]> {
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase
    .from("whatsapp_campaigns")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data || []) as Campaign[];
}

export async function getRunningCampaigns(): Promise<Campaign[]> {
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase
    .from("whatsapp_campaigns")
    .select("*")
    .eq("status", "running")
    .order("created_at", { ascending: true });
  return (data || []) as Campaign[];
}

export async function nextPendingRecipients(campaignId: string, limit: number): Promise<CampaignRecipient[]> {
  const supabase = admin();
  if (!supabase) return [];
  const { data } = await supabase
    .from("whatsapp_campaign_recipients")
    .select("id, campaign_id, phone, variables, status")
    .eq("campaign_id", campaignId)
    .eq("status", "pending")
    .limit(limit);
  return (data || []) as CampaignRecipient[];
}

export async function markRecipient(
  id: string,
  status: "sent" | "failed" | "skipped",
  extra?: { error?: string; wa_message_id?: string },
) {
  const supabase = admin();
  if (!supabase) return;
  await supabase
    .from("whatsapp_campaign_recipients")
    .update({
      status,
      error: extra?.error ?? null,
      wa_message_id: extra?.wa_message_id ?? null,
      sent_at: new Date().toISOString(),
    })
    .eq("id", id);
}

export async function bumpCampaignCounts(campaignId: string, field: "sent" | "failed" | "skipped") {
  const supabase = admin();
  if (!supabase) return;
  const { data } = await supabase.from("whatsapp_campaigns").select("sent, failed, skipped").eq("id", campaignId).single();
  if (!data) return;
  const next = { sent: data.sent, failed: data.failed, skipped: data.skipped } as Record<string, number>;
  next[field] = (next[field] || 0) + 1;
  await supabase.from("whatsapp_campaigns").update({ ...next, updated_at: new Date().toISOString() }).eq("id", campaignId);
}

export async function finishIfDone(campaignId: string) {
  const supabase = admin();
  if (!supabase) return;
  const { count } = await supabase
    .from("whatsapp_campaign_recipients")
    .select("id", { count: "exact", head: true })
    .eq("campaign_id", campaignId)
    .eq("status", "pending");
  if ((count ?? 0) === 0) {
    await supabase.from("whatsapp_campaigns").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", campaignId);
  }
}

export async function setCampaignStatus(campaignId: string, status: CampaignStatus) {
  const supabase = admin();
  if (!supabase) return;
  await supabase.from("whatsapp_campaigns").update({ status, updated_at: new Date().toISOString() }).eq("id", campaignId);
}
