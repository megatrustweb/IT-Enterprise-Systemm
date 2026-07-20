-- Asset lifecycle history (assign / return / transfer) with date & time.
-- Run in Supabase SQL editor. Does not change existing assets workflow.

create table if not exists public.asset_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  asset_id bigint not null references public.assets (id) on delete cascade,
  event_type text not null check (event_type in ('assigned', 'returned', 'transferred')),
  employee_id bigint null,
  employee_name text null,
  from_employee_id bigint null,
  from_employee_name text null,
  note text null,
  created_at timestamptz not null default now()
);

create index if not exists asset_lifecycle_events_asset_id_created_at_idx
  on public.asset_lifecycle_events (asset_id, created_at desc);

comment on table public.asset_lifecycle_events is
  'Immutable custody lifecycle log for each asset: assigned, returned, transferred.';

alter table public.asset_lifecycle_events enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'asset_lifecycle_events'
      and policyname = 'allow_select_asset_lifecycle'
  ) then
    create policy allow_select_asset_lifecycle
      on public.asset_lifecycle_events
      for select
      to anon, authenticated
      using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'asset_lifecycle_events'
      and policyname = 'allow_insert_asset_lifecycle'
  ) then
    create policy allow_insert_asset_lifecycle
      on public.asset_lifecycle_events
      for insert
      to anon, authenticated
      with check (true);
  end if;
end $$;
