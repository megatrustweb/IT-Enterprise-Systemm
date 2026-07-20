-- Unified Core Billing: subscription profile + PDF invoices per provider.
-- Run in Supabase SQL Editor, then create Storage bucket (see bottom).

-- 1) Subscription / renewal profile per provider
create table if not exists public.provider_billing_profiles (
  provider_id text primary key,
  provider_name text not null,
  account_email text,
  plan_name text,
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'yearly', 'custom')),
  currency text not null default 'USD'
    check (currency in ('EGP', 'USD', 'EUR', 'SAR')),
  amount numeric(14, 2) not null default 0,
  renewal_date date,
  notes text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 2) Invoice archive (each uploaded PDF = one cost row)
create table if not exists public.provider_billing_invoices (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null,
  provider_name text not null,
  title text,
  invoice_date date not null default current_date,
  renewal_date date,
  amount numeric(14, 2) not null default 0,
  currency text not null default 'USD'
    check (currency in ('EGP', 'USD', 'EUR', 'SAR')),
  file_name text not null,
  file_url text not null,
  storage_path text not null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists provider_billing_invoices_provider_created_idx
  on public.provider_billing_invoices (provider_id, created_at desc);

create index if not exists provider_billing_invoices_provider_date_idx
  on public.provider_billing_invoices (provider_id, invoice_date desc);

alter table public.provider_billing_profiles enable row level security;
alter table public.provider_billing_invoices enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'provider_billing_profiles'
      and policyname = 'allow_all_provider_billing_profiles'
  ) then
    create policy allow_all_provider_billing_profiles
      on public.provider_billing_profiles
      for all
      to anon, authenticated
      using (true)
      with check (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'provider_billing_invoices'
      and policyname = 'allow_all_provider_billing_invoices'
  ) then
    create policy allow_all_provider_billing_invoices
      on public.provider_billing_invoices
      for all
      to anon, authenticated
      using (true)
      with check (true);
  end if;
end $$;

-- ============================================================
-- STORAGE (do this in Supabase Dashboard → Storage):
-- 1. Create bucket: provider-billing-invoices
-- 2. Set Public bucket = ON  (so PDF view/download links work)
-- 3. Optional policies (Storage → Policies):
--    - Allow SELECT for anon/authenticated
--    - Allow INSERT for anon/authenticated
--    - Allow DELETE for anon/authenticated
-- ============================================================
