-- Admin activity feed for IT user actions (m_2031 and similar).
-- Run in Supabase SQL editor.

create table if not exists public.admin_activity_notifications (
  id uuid primary key default gen_random_uuid(),
  actor_username text not null,
  actor_display_name text,
  action_type text not null,
  entity_type text not null,
  entity_label text,
  summary_ar text not null,
  summary_en text not null,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_activity_notifications_created_at_idx
  on public.admin_activity_notifications (created_at desc);

create index if not exists admin_activity_notifications_actor_idx
  on public.admin_activity_notifications (actor_username);

alter table public.admin_activity_notifications enable row level security;

-- Allow authenticated/anon inserts from the app (service role bypasses RLS).
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'admin_activity_notifications'
      and policyname = 'allow_insert_admin_activity'
  ) then
    create policy allow_insert_admin_activity
      on public.admin_activity_notifications
      for insert
      to anon, authenticated
      with check (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'admin_activity_notifications'
      and policyname = 'allow_select_admin_activity'
  ) then
    create policy allow_select_admin_activity
      on public.admin_activity_notifications
      for select
      to anon, authenticated
      using (true);
  end if;
end $$;
