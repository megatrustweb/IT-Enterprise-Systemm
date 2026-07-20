-- Allow the "melsya" product line (and uae) on call_center_agents.
-- The old CHECK constraint only permitted a subset of brands, which made adding /
-- moving a Melsya agent fail with:
--   new row for relation "call_center_agents" violates check constraint
--   "call_center_agents_brand_check"
--
-- Run this once in the Supabase SQL editor.

alter table call_center_agents
  drop constraint if exists call_center_agents_brand_check;

alter table call_center_agents
  add constraint call_center_agents_brand_check
  check (brand is null or brand in ('sanad', 'birdie', 'melsya', 'uae'));
