-- Employee subscriptions & access permissions (per employee profile).
-- Run in Supabase SQL editor.

alter table public.employees
  add column if not exists access_permissions jsonb default '{}'::jsonb;

comment on column public.employees.access_permissions is
  'Employee IT access profile: ADC, Tools, OpenVPN, Technical Access Cloud, Infrastructure, Social Media';
