-- ============================================================================
-- Birdie Sales Target Tracker
-- ----------------------------------------------------------------------------
-- A self-contained, back-compatible add-on for the Birdie sales agents:
--   * agent_sales            — one row per sale an agent records from the inbox.
--                              A sale is "pending" until its installation is
--                              confirmed, then "confirmed" (it counts & pays).
--   * agent_sales_targets    — the monthly target a manager assigns per agent.
--   * sales_commission_tiers — the per-sale commission rate by achieved count.
--
-- Monthly reset is implicit: every row carries its sale_month ('YYYY-MM'), so
-- each month is counted fresh — no cron, no destructive wipe, full history kept.
--
-- Security posture matches the hardened tables: anon/authenticated are revoked
-- and RLS is enabled. The app reaches these ONLY through the service-role key
-- (which bypasses RLS), exactly like the other operational tables.
--
-- Idempotent: safe to run more than once. Run in the Supabase SQL editor.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Sales ledger
-- ---------------------------------------------------------------------------
create table if not exists public.agent_sales (
  id              bigserial primary key,
  agent_username  text not null,
  brand           text not null default 'birdie',
  sale_month      text not null,                 -- 'YYYY-MM', set by the app
  customer_phone  text,
  customer_name   text,
  product_id      text,
  product_name    text,
  amount          numeric,
  currency        text not null default 'SAR',
  source          text,                          -- e.g. 'whatsapp'
  status          text not null default 'pending'
                    check (status in ('pending', 'confirmed', 'cancelled')),
  created_at      timestamptz not null default now(),
  confirmed_at    timestamptz,
  confirmed_by    text                           -- manager username / 'installation-team'
);

create index if not exists agent_sales_agent_month_idx
  on public.agent_sales (agent_username, sale_month);
create index if not exists agent_sales_status_idx
  on public.agent_sales (status);
create index if not exists agent_sales_brand_month_idx
  on public.agent_sales (brand, sale_month);

-- ---------------------------------------------------------------------------
-- 2) Monthly targets (manager-set)
-- ---------------------------------------------------------------------------
create table if not exists public.agent_sales_targets (
  agent_username  text not null,
  sale_month      text not null,                 -- 'YYYY-MM'
  target          integer not null default 0,
  set_by          text,
  updated_at      timestamptz not null default now(),
  primary key (agent_username, sale_month)
);

-- ---------------------------------------------------------------------------
-- 3) Commission tiers (brand-wide; edited from the management page)
--    rate_per_sale = SAR earned for each CONFIRMED sale whose 1-based rank
--    falls within [min_sales, max_sales].  max_sales NULL = open-ended.
-- ---------------------------------------------------------------------------
create table if not exists public.sales_commission_tiers (
  id            serial primary key,
  brand         text not null default 'birdie',
  min_sales     integer not null,
  max_sales     integer,                          -- NULL = no upper bound
  rate_per_sale numeric not null,
  active        boolean not null default true,
  sort          integer not null default 0,
  updated_at    timestamptz not null default now()
);

-- Tentative starter tiers — THESE ARE PLACEHOLDERS pending management approval.
-- Only seeded if the table is empty, so a re-run never overwrites edited values.
insert into public.sales_commission_tiers (brand, min_sales, max_sales, rate_per_sale, sort)
select * from (values
  ('birdie',  1, 10,  300::numeric, 1),
  ('birdie', 11, 20,  400::numeric, 2),
  ('birdie', 21, null, 550::numeric, 3)
) as seed(brand, min_sales, max_sales, rate_per_sale, sort)
where not exists (select 1 from public.sales_commission_tiers where brand = 'birdie');

-- ---------------------------------------------------------------------------
-- 4) Lock down: no anon/authenticated access; service-role (app) bypasses RLS.
-- ---------------------------------------------------------------------------
revoke all on public.agent_sales            from anon, authenticated;
revoke all on public.agent_sales_targets    from anon, authenticated;
revoke all on public.sales_commission_tiers from anon, authenticated;

alter table public.agent_sales            enable row level security;
alter table public.agent_sales_targets     enable row level security;
alter table public.sales_commission_tiers  enable row level security;

-- ---------------------------------------------------------------------------
-- ROLLBACK (manual, if ever needed):
--   drop table if exists public.agent_sales;
--   drop table if exists public.agent_sales_targets;
--   drop table if exists public.sales_commission_tiers;
-- ============================================================================
