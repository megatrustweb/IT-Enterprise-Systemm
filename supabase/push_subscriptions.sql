-- ============================================================
-- Web Push subscriptions for the mobile app's background notifications.
-- Run once in the Supabase SQL Editor. Additive & idempotent.
-- ============================================================

create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  username    text not null,
  team        text,
  p256dh      text not null,
  auth        text not null,
  user_agent  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists push_subscriptions_username_idx on public.push_subscriptions (username);
create index if not exists push_subscriptions_team_idx on public.push_subscriptions (team);

alter table public.push_subscriptions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'push_subscriptions'
      and policyname = 'allow_all_push_subscriptions'
  ) then
    create policy allow_all_push_subscriptions
      on public.push_subscriptions for all
      to anon, authenticated using (true) with check (true);
  end if;
end $$;
