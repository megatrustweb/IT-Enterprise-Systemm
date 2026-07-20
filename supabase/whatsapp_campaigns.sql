-- WhatsApp campaigns (paced bulk sending with anti-ban limits).
-- Run in Supabase SQL Editor. Safe & additive.

create table if not exists public.whatsapp_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  brand text,
  template text not null,
  status text not null default 'running'
    check (status in ('running', 'paused', 'done', 'cancelled')),
  created_by text,
  total int not null default 0,
  sent int not null default 0,
  failed int not null default 0,
  skipped int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists whatsapp_campaigns_status_idx
  on public.whatsapp_campaigns (status, created_at desc);

create table if not exists public.whatsapp_campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.whatsapp_campaigns (id) on delete cascade,
  phone text not null,
  variables jsonb not null default '{}'::jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'failed', 'skipped')),
  error text,
  wa_message_id text,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists wa_campaign_recipients_pending_idx
  on public.whatsapp_campaign_recipients (campaign_id, status);

alter table public.whatsapp_campaigns enable row level security;
alter table public.whatsapp_campaign_recipients enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='whatsapp_campaigns' and policyname='allow_all_whatsapp_campaigns') then
    create policy allow_all_whatsapp_campaigns on public.whatsapp_campaigns for all to anon, authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='whatsapp_campaign_recipients' and policyname='allow_all_wa_campaign_recipients') then
    create policy allow_all_wa_campaign_recipients on public.whatsapp_campaign_recipients for all to anon, authenticated using (true) with check (true);
  end if;
end $$;
