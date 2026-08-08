-- ============================================================
-- Live per-conversation lock — one agent works a chat at a time.
-- Run once in the Supabase SQL Editor. Additive & idempotent.
--
-- The support line is a shared queue: every agent (and the manager) sees every
-- conversation. But two people typing to the same customer at once would talk
-- over each other, so whoever OPENS a conversation holds it; everyone else sees
-- it read-only until they leave or go idle. The manager is not exempt.
--
-- The lock is heartbeat-based: the viewer refreshes it every ~20s, and it is
-- considered released once no heartbeat has arrived for TTL seconds (so a closed
-- tab or a crash never wedges a conversation shut).
-- ============================================================

create table if not exists public.whatsapp_conversation_locks (
  customer_phone text not null,
  instance       text not null default '',
  locked_by      text not null,
  locked_by_name text,
  locked_at      timestamptz not null default now(),
  heartbeat_at   timestamptz not null default now(),
  primary key (customer_phone, instance)
);

alter table public.whatsapp_conversation_locks enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'whatsapp_conversation_locks'
      and policyname = 'allow_all_whatsapp_conversation_locks'
  ) then
    create policy allow_all_whatsapp_conversation_locks
      on public.whatsapp_conversation_locks for all
      to anon, authenticated using (true) with check (true);
  end if;
end $$;

-- ------------------------------------------------------------
-- Atomic acquire / take-over / heartbeat.
-- Returns the CURRENT holder after the attempt, and whether it is the caller.
-- The conflicting UPDATE only fires when the caller already holds the lock or
-- the existing one has gone stale, so a live lock held by someone else is never
-- stolen — two simultaneous opens resolve to exactly one winner.
-- ------------------------------------------------------------
create or replace function public.acquire_whatsapp_lock(
  p_phone text,
  p_instance text,
  p_user text,
  p_name text,
  p_ttl_seconds int default 45
)
returns table (held boolean, locked_by text, locked_by_name text)
language plpgsql
as $$
begin
  insert into public.whatsapp_conversation_locks as l
    (customer_phone, instance, locked_by, locked_by_name, locked_at, heartbeat_at)
  values (p_phone, coalesce(p_instance, ''), p_user, p_name, now(), now())
  on conflict (customer_phone, instance) do update
    set locked_by      = excluded.locked_by,
        locked_by_name = excluded.locked_by_name,
        locked_at      = case when l.locked_by = excluded.locked_by then l.locked_at else now() end,
        heartbeat_at   = now()
    where l.locked_by = p_user
       or l.heartbeat_at < now() - make_interval(secs => p_ttl_seconds);

  return query
    select (cl.locked_by = p_user) as held, cl.locked_by, cl.locked_by_name
    from public.whatsapp_conversation_locks cl
    where cl.customer_phone = p_phone and cl.instance = coalesce(p_instance, '');
end;
$$;

-- Release only if the caller is the holder (a stale caller can't free someone else).
create or replace function public.release_whatsapp_lock(
  p_phone text, p_instance text, p_user text
) returns void language sql as $$
  delete from public.whatsapp_conversation_locks
  where customer_phone = p_phone
    and instance = coalesce(p_instance, '')
    and locked_by = p_user;
$$;

grant execute on function public.acquire_whatsapp_lock(text, text, text, text, int) to anon, authenticated, service_role;
grant execute on function public.release_whatsapp_lock(text, text, text) to anon, authenticated, service_role;
