-- Fix pack 031: team titles and the gold team tick. Safe to run more than once. Also appended to schema.sql.
--   * Adds profiles.team_title (for example "Founder and CEO" or "Co-Founder").
--   * When a member has a team title, the app shows it as a gold team badge in place of their role badge,
--     and their verified tick shows in gold instead of green.
--   * The member's real role (registered / unregistered / researcher / student) is NOT changed, so referrals,
--     the referral directory and everything else keep working exactly as before.
--   * Only admins can set or clear a team title (Admin > Members > Team title). Members can't set it on themselves.
--   * At the end it gives the three PsyHuddle team accounts their titles and the tick.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists team_title text;
alter table profiles drop constraint if exists profiles_team_title_len;
alter table profiles add constraint profiles_team_title_len check (team_title is null or char_length(team_title) between 1 and 40);

create or replace function guard_team_title() returns trigger
language plpgsql as $$
begin
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    new.team_title := old.team_title;  -- members can't give themselves a team title
  end if;
  return new;
end $$;
drop trigger if exists profiles_team_title on profiles;
create trigger profiles_team_title before update on profiles for each row execute function guard_team_title();

-- Admin action: set a team title, or clear it with null / an empty string.
create or replace function set_team_title(uid uuid, title text) returns text
language plpgsql security definer set search_path = public as $$
declare t text := nullif(btrim(coalesce(title, '')), '');
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update profiles set team_title = t where id = uid;
  return t;
end $$;
revoke all on function set_team_title(uuid, text) from public, anon;
grant execute on function set_team_title(uuid, text) to authenticated;

-- The PsyHuddle team. Titles plus the verified tick (kept if they already have one).
update profiles p
   set team_title = v.title,
       verified_at = coalesce(p.verified_at, now())
  from (values ('meetvishnumn', 'Founder and CEO'),
               ('madhavanb03', 'Co-Founder'),
               ('neerajgurjar021', 'Co-Founder')) as v(username, title)
 where lower(p.username) = v.username;

-- Shows what was set. If a username is missing here, that account doesn't exist yet (or uses a different username):
-- set it later from Admin > Members.
select username, team_title, verified_at is not null as has_tick, role
  from profiles where team_title is not null order by username;
