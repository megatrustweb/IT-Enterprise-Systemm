-- Tracks phones that already received the automatic after-call WhatsApp message,
-- so Sanad sends it only ONCE per number (first call), never on repeat calls.
-- This reduces messaging non-WhatsApp numbers repeatedly (anti-ban / anti-flood).

create table if not exists whatsapp_after_call_once (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  brand text not null default 'sanad',
  first_sent_at timestamptz not null default now(),
  constraint whatsapp_after_call_once_phone_brand_key unique (phone, brand)
);

create index if not exists idx_whatsapp_after_call_once_phone
  on whatsapp_after_call_once (phone, brand);
