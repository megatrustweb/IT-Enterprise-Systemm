-- ============================================================
-- Separate group chats from individual chats (WhatsApp-style tabs).
-- Run once in the Supabase SQL Editor. Additive & idempotent.
-- ============================================================

alter table public.whatsapp_conversations
  add column if not exists is_group boolean not null default false;

-- Backfill: a conversation is a group if any of its messages arrived on a
-- WhatsApp group JID (…@g.us) or was tagged as a group during the import.
update public.whatsapp_conversations c
set is_group = true
where c.is_group = false
  and exists (
    select 1 from public.whatsapp_messages m
    where m.customer_phone = c.customer_phone
      and (
        (m.raw_payload->>'jid_kind') = 'group'
        or (m.raw_payload->>'jid') like '%@g.us'
      )
  );

create index if not exists whatsapp_conversations_is_group_idx
  on public.whatsapp_conversations (is_group);

select is_group, count(*) from public.whatsapp_conversations group by is_group;
