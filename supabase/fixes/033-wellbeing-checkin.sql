-- Fix pack 033: private wellbeing check-in. Safe to run more than once. Also appended to schema.sql.
--
-- An optional, once-a-week "How are you doing?" card on Home that points members to peer support and
-- helplines. It is not a clinical tool and gives no scores or diagnoses.
--
-- PRIVACY: both tables can only be read or changed by the member themselves. There is deliberately NO
-- is_admin() clause, no admin function, and nothing here feeds the usage dashboard, the digest or any
-- notification. Rows are removed with the account (on delete cascade) and check-ins older than a year
-- are removed automatically. Members can download them (Settings > Download my data) or clear them.
--
-- 1. wellbeing_prefs: whether the weekly card shows, and "not this week" snoozes. No row = on.
-- 2. wellbeing_checkins: one of five plain answers and a date. No free text is stored.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists wellbeing_prefs (
  user_id uuid primary key references profiles(id) on delete cascade,
  prompts_on boolean not null default true,
  snoozed_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table wellbeing_prefs enable row level security;

drop policy if exists "own prefs read" on wellbeing_prefs;
create policy "own prefs read" on wellbeing_prefs for select to authenticated using (user_id = auth.uid());
drop policy if exists "own prefs insert" on wellbeing_prefs;
create policy "own prefs insert" on wellbeing_prefs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own prefs update" on wellbeing_prefs;
create policy "own prefs update" on wellbeing_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own prefs delete" on wellbeing_prefs;
create policy "own prefs delete" on wellbeing_prefs for delete to authenticated using (user_id = auth.uid());

create table if not exists wellbeing_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  feeling text not null check (feeling in ('good','okay','stretched','low','struggling')),
  created_at timestamptz not null default now()
);
create index if not exists wellbeing_checkins_user_idx on wellbeing_checkins (user_id, created_at desc);
alter table wellbeing_checkins enable row level security;

drop policy if exists "own checkins read" on wellbeing_checkins;
create policy "own checkins read" on wellbeing_checkins for select to authenticated using (user_id = auth.uid());
drop policy if exists "own checkins insert" on wellbeing_checkins;
create policy "own checkins insert" on wellbeing_checkins for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own checkins delete" on wellbeing_checkins;
create policy "own checkins delete" on wellbeing_checkins for delete to authenticated using (user_id = auth.uid());
-- No update policy: an answer is kept as given (or deleted).

-- On each new check-in: stamp the time, cap at 10 a day, and drop that member's check-ins older than a year.
create or replace function guard_wellbeing_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from wellbeing_checkins where user_id = new.user_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have checked in a lot today. Try again tomorrow.';
  end if;
  delete from wellbeing_checkins where user_id = new.user_id and created_at < now() - interval '365 days';
  return new;
end $$;
drop trigger if exists wellbeing_checkins_guard on wellbeing_checkins;
create trigger wellbeing_checkins_guard before insert on wellbeing_checkins for each row execute function guard_wellbeing_checkin();

create or replace function touch_wellbeing_prefs() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists wellbeing_prefs_touch on wellbeing_prefs;
create trigger wellbeing_prefs_touch before insert or update on wellbeing_prefs for each row execute function touch_wellbeing_prefs();

grant select, insert, update, delete on wellbeing_prefs to authenticated;
grant select, insert, delete on wellbeing_checkins to authenticated;
revoke all on wellbeing_prefs, wellbeing_checkins from anon;
