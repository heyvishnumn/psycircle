-- Fix pack 037: mood check-in redesign. Run after 033. Safe to run more than once. Also appended to schema.sql.
--
-- 1. wellbeing_checkins.reasons: up to 3 tags from a fixed list ("What is making you feel this way?").
--    Fixed words only, never free text.
-- 2. Members can edit today's check-in (the pencil on the summary card), only their own and only within
--    24 hours. user_id and created_at can't be changed.
-- PRIVACY is unchanged: own-only, no is_admin() clause, nothing feeds admin, usage, emails or alerts.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table wellbeing_checkins add column if not exists reasons text[] not null default '{}';

alter table wellbeing_checkins drop constraint if exists wellbeing_checkins_reasons_check;
alter table wellbeing_checkins add constraint wellbeing_checkins_reasons_check check (
  cardinality(reasons) <= 3 and reasons <@ array[
    'work','caseload','studies','family','friends','relationships','health','sleep',
    'thoughts','stress','self_care','life_change','loss','other'
  ]::text[]
);

drop policy if exists "own checkins update today" on wellbeing_checkins;
create policy "own checkins update today" on wellbeing_checkins for update to authenticated
  using (user_id = auth.uid() and created_at > now() - interval '1 day')
  with check (user_id = auth.uid());
grant update (feeling, reasons) on wellbeing_checkins to authenticated;

create or replace function guard_wellbeing_checkin_edit() returns trigger
language plpgsql as $$
begin
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists wellbeing_checkins_edit_guard on wellbeing_checkins;
create trigger wellbeing_checkins_edit_guard before update on wellbeing_checkins for each row execute function guard_wellbeing_checkin_edit();
