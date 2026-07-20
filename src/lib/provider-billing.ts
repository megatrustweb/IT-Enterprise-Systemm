import { supabase } from "@/lib/supabase";
import {
  PROVIDER_BILLING_BUCKET,
  type CoreBillingProvider,
} from "@/lib/core-billing-providers";

export type ProviderBillingProfile = {
  provider_id: string;
  provider_name: string;
  account_email: string | null;
  plan_name: string | null;
  billing_cycle: "monthly" | "yearly" | "custom";
  currency: "EGP" | "USD" | "EUR" | "SAR";
  amount: number;
  renewal_date: string | null;
  notes: string | null;
  updated_at?: string;
  created_at?: string;
};

export type ProviderBillingInvoice = {
  id: string;
  provider_id: string;
  provider_name: string;
  title: string | null;
  invoice_date: string;
  renewal_date: string | null;
  amount: number;
  currency: "EGP" | "USD" | "EUR" | "SAR";
  file_name: string;
  file_url: string;
  storage_path: string;
  notes: string | null;
  created_at: string;
};

export function formatBillingMoney(
  amount: number,
  currency: ProviderBillingInvoice["currency"],
) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "USD" || currency === "EUR" ? 2 : 0,
  }).format(Number(amount || 0));
}

export function emptyProviderProfile(
  provider: CoreBillingProvider,
): ProviderBillingProfile {
  return {
    provider_id: provider.id,
    provider_name: provider.name,
    account_email: "",
    plan_name: "",
    billing_cycle: "monthly",
    currency: provider.currency,
    amount: 0,
    renewal_date: "",
    notes: "",
  };
}

export async function fetchProviderBillingProfile(providerId: string) {
  const { data, error } = await supabase
    .from("provider_billing_profiles")
    .select("*")
    .eq("provider_id", providerId)
    .maybeSingle();

  if (error) {
    return { profile: null as ProviderBillingProfile | null, error };
  }

  return { profile: (data as ProviderBillingProfile) ?? null, error: null };
}

export async function upsertProviderBillingProfile(
  profile: ProviderBillingProfile,
) {
  const payload = {
    ...profile,
    account_email: profile.account_email?.trim() || null,
    plan_name: profile.plan_name?.trim() || null,
    renewal_date: profile.renewal_date?.trim() || null,
    notes: profile.notes?.trim() || null,
    amount: Number(profile.amount || 0),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("provider_billing_profiles")
    .upsert(payload, { onConflict: "provider_id" })
    .select("*")
    .single();

  return { profile: data as ProviderBillingProfile | null, error };
}

export async function fetchProviderBillingInvoices(providerId: string) {
  const { data, error } = await supabase
    .from("provider_billing_invoices")
    .select("*")
    .eq("provider_id", providerId)
    .order("invoice_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error) {
    return { invoices: [] as ProviderBillingInvoice[], error };
  }

  return {
    invoices: (data as ProviderBillingInvoice[]) ?? [],
    error: null,
  };
}

export async function uploadProviderBillingInvoice(input: {
  provider: CoreBillingProvider;
  title: string;
  invoiceDate: string;
  renewalDate: string;
  amount: number;
  currency: ProviderBillingInvoice["currency"];
  notes: string;
  file: File;
}) {
  const safeName = input.file.name.replace(/[^\w.\-()+ ]+/g, "_");
  const storagePath = `${input.provider.id}/${Date.now()}-${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from(PROVIDER_BILLING_BUCKET)
    .upload(storagePath, input.file, {
      cacheControl: "3600",
      upsert: false,
      contentType: input.file.type || "application/pdf",
    });

  if (uploadError) {
    return { invoice: null as ProviderBillingInvoice | null, error: uploadError };
  }

  const { data: publicUrlData } = supabase.storage
    .from(PROVIDER_BILLING_BUCKET)
    .getPublicUrl(storagePath);

  const { data, error } = await supabase
    .from("provider_billing_invoices")
    .insert({
      provider_id: input.provider.id,
      provider_name: input.provider.name,
      title: input.title.trim() || input.file.name,
      invoice_date: input.invoiceDate,
      renewal_date: input.renewalDate.trim() || null,
      amount: Number(input.amount || 0),
      currency: input.currency,
      file_name: input.file.name,
      file_url: publicUrlData.publicUrl,
      storage_path: storagePath,
      notes: input.notes.trim() || null,
    })
    .select("*")
    .single();

  return { invoice: data as ProviderBillingInvoice | null, error };
}

export async function deleteProviderBillingInvoice(invoice: ProviderBillingInvoice) {
  if (invoice.storage_path) {
    await supabase.storage
      .from(PROVIDER_BILLING_BUCKET)
      .remove([invoice.storage_path]);
  }

  const { error } = await supabase
    .from("provider_billing_invoices")
    .delete()
    .eq("id", invoice.id);

  return { error };
}
