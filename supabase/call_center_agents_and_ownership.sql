-- ============================================================
-- Omnichannel Inbox + Call-Center automation foundation
-- Run in Supabase SQL Editor. Safe & additive (create if not exists).
--
-- Tables:
--   1) call_center_agents   — DB-backed agent registry (replaces the
--                             hardcoded CALL_CENTER_AGENT_PROFILES / SIP maps).
--   2) customer_owners      — one owner agent per customer phone.
--   3) ownership_transfers  — transfer-with-approval requests between agents.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Agent registry
--    username = email-derived (m_<digits>), matches employees.username.
--    sip_extension = entered MANUALLY by admin on create.
-- ------------------------------------------------------------
create table if not exists public.call_center_agents (
  username text primary key,
  display_name text not null,
  email text,
  employee_id text,
  region text
    check (region in ('egypt', 'ksa', 'uae')),
  brand text
    check (brand in ('sanad', 'birdie', 'uae')),
  sip_extension text,
  suitecrm_user_id text,
  suitecrm_aliases jsonb not null default '[]'::jsonb,
  role text not null default 'agent'
    check (role in ('agent', 'supervisor', 'manager')),
  allowed_paths jsonb not null default '[]'::jsonb,
  status text not null default 'active'
    check (status in ('active', 'paused')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists call_center_agents_brand_idx
  on public.call_center_agents (brand);

create index if not exists call_center_agents_status_idx
  on public.call_center_agents (status);

-- ------------------------------------------------------------
-- 2) Customer ownership (one owner per phone)
--    New customers are assigned MANUALLY by admin/manager.
-- ------------------------------------------------------------
create table if not exists public.customer_owners (
  customer_phone text primary key,
  owner_username text references public.call_center_agents (username) on delete set null,
  owner_name text,
  line_brand text
    check (line_brand in ('sanad', 'birdie', 'uae')),
  customer_name text,
  assigned_by text,
  first_contact_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_owners_owner_idx
  on public.customer_owners (owner_username);

-- ------------------------------------------------------------
-- 3) Ownership transfer requests (transfer-with-approval)
--    Agent B opens a customer owned by Agent A -> requests transfer;
--    original owner OR a manager approves before ownership moves.
-- ------------------------------------------------------------
create table if not exists public.ownership_transfers (
  id uuid primary key default gen_random_uuid(),
  customer_phone text not null,
  customer_name text,
  from_username text,
  to_username text not null,
  requested_by text not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  reason text,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists ownership_transfers_status_idx
  on public.ownership_transfers (status, created_at desc);

create index if not exists ownership_transfers_phone_idx
  on public.ownership_transfers (customer_phone);

-- ------------------------------------------------------------
-- Row Level Security (match the rest of the project: allow-all;
-- real isolation is enforced in the API layer by owner_username).
-- ------------------------------------------------------------
alter table public.call_center_agents enable row level security;
alter table public.customer_owners enable row level security;
alter table public.ownership_transfers enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'call_center_agents'
      and policyname = 'allow_all_call_center_agents'
  ) then
    create policy allow_all_call_center_agents
      on public.call_center_agents for all
      to anon, authenticated using (true) with check (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'customer_owners'
      and policyname = 'allow_all_customer_owners'
  ) then
    create policy allow_all_customer_owners
      on public.customer_owners for all
      to anon, authenticated using (true) with check (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'ownership_transfers'
      and policyname = 'allow_all_ownership_transfers'
  ) then
    create policy allow_all_ownership_transfers
      on public.ownership_transfers for all
      to anon, authenticated using (true) with check (true);
  end if;
end $$;

-- ------------------------------------------------------------
-- Seed the current hardcoded agents so the DB registry is live
-- from day one. region/brand left null where unknown -> set from UI.
-- ------------------------------------------------------------
insert into public.call_center_agents
  (username, display_name, sip_extension, suitecrm_user_id, suitecrm_aliases, role)
values
  ('m_5000', 'Noura Raafat',  '1010',  '1b486929-d514-01ae-0141-6a36a5c7e935', '[]'::jsonb, 'agent'),
  ('m_4058', 'Mariam Mohamed','20',    'a163c176-8be0-b7a6-4d65-6a38389a9976', '["Marim Sanad"]'::jsonb, 'agent'),
  ('m_748',  'Esraa Ahmed',   '10010', 'c47dc84e-0cf4-f396-d6ee-6a382241005b', '[]'::jsonb, 'agent'),
  ('m_518',  'Call Center & CRM Manager', '518', null, '[]'::jsonb, 'manager')
on conflict (username) do nothing;
