-- ============================================================
-- Birdie Technical Support — dedicated WhatsApp support inbox
-- Run once in the Supabase SQL Editor. Additive & idempotent.
--
-- Why: the Saudi number (Evolution instance "birdie", +966503959778) becomes a
-- SUPPORT-ONLY line. Its conversations must be visible to the Birdie Tech Support
-- team only — not to MegaChat, not to Moderation, not to the call-center manager.
--
-- Conversations were previously keyed by customer_phone alone, with no record of
-- WHICH of our numbers the customer wrote to. That made per-number scoping
-- impossible, so we add the missing dimension here.
-- ============================================================

-- ------------------------------------------------------------
-- 1) Which of OUR numbers a conversation belongs to.
--    NULL = legacy rows (created before this column existed).
-- ------------------------------------------------------------
alter table public.whatsapp_conversations
  add column if not exists instance text;

create index if not exists whatsapp_conversations_instance_idx
  on public.whatsapp_conversations (instance);

-- A customer may now hold one conversation PER number (e.g. a sales thread on
-- birdie_2 and a support thread on birdie). Drop any legacy UNIQUE on
-- customer_phone alone, which would block that.
do $$
declare
  c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'whatsapp_conversations'
      and con.contype = 'u'
      and (
        select array_agg(att.attname::text order by att.attname)
        from unnest(con.conkey) k
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k
      ) = array['customer_phone']
  loop
    execute format('alter table public.whatsapp_conversations drop constraint %I', c.conname);
  end loop;

  -- Same for a bare unique INDEX not backed by a constraint.
  for c in
    select i.indexrelid::regclass::text as idxname
    from pg_index i
    join pg_class rel on rel.oid = i.indrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'whatsapp_conversations'
      and i.indisunique
      and not i.indisprimary
      and (
        select array_agg(att.attname::text order by att.attname)
        from unnest(i.indkey::int[]) k
        join pg_attribute att on att.attrelid = i.indrelid and att.attnum = k
      ) = array['customer_phone']
  loop
    execute format('drop index if exists %s', c.idxname);
  end loop;
end $$;

-- One conversation per (customer, number). COALESCE keeps legacy NULL rows unique
-- too — a plain UNIQUE would treat every NULL as distinct and allow duplicates.
create unique index if not exists whatsapp_conversations_phone_instance_uidx
  on public.whatsapp_conversations (customer_phone, coalesce(instance, ''));

-- ------------------------------------------------------------
-- 2) New team: birdie_support (chat-only, like moderation).
-- ------------------------------------------------------------
alter table public.call_center_agents
  drop constraint if exists call_center_agents_team_check;

alter table public.call_center_agents
  add constraint call_center_agents_team_check
  check (team in ('call_center', 'moderation', 'birdie_support'));

-- ------------------------------------------------------------
-- 3) customer_owners.line_brand was never widened past the original three.
--    'melsya' has been in use on the agents table since the Melsya launch, and
--    support conversations need their own line value.
-- ------------------------------------------------------------
alter table public.customer_owners
  drop constraint if exists customer_owners_line_brand_check;

alter table public.customer_owners
  add constraint customer_owners_line_brand_check
  check (line_brand in ('sanad', 'birdie', 'melsya', 'uae', 'birdie_support'));

-- ------------------------------------------------------------
-- 4) The department agents get attached to.
--    Name is matched by /api/call-center/agents to auto-assign team.
-- ------------------------------------------------------------
insert into public.departments (name)
select 'Birdie Technical Support'
where not exists (
  select 1 from public.departments where lower(name) = lower('Birdie Technical Support')
);

-- ------------------------------------------------------------
-- Verify
-- ------------------------------------------------------------
select 'departments' as check, id::text as value, name as detail
from public.departments where lower(name) = lower('Birdie Technical Support')
union all
select 'conversations.instance', count(*)::text, 'rows with instance set'
from public.whatsapp_conversations where instance is not null
union all
select 'conversations.total', count(*)::text, 'rows total'
from public.whatsapp_conversations;
