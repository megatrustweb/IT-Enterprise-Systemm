-- Adds the "team" dimension to call_center_agents so a user can belong to either
-- the Call Center (calls + chat) or the Moderation team (chat only, no calls) while
-- reusing the same infrastructure. Existing agents default to 'call_center'.
--
-- Run once in the Supabase SQL editor.

alter table call_center_agents
  add column if not exists team text not null default 'call_center';

alter table call_center_agents
  drop constraint if exists call_center_agents_team_check;

alter table call_center_agents
  add constraint call_center_agents_team_check
  check (team in ('call_center', 'moderation'));
