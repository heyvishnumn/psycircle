-- Fix pack 023: pilot cap and waiting list. Safe to run more than once. Also appended to schema.sql.
--   * New sign-ups are let in until the pilot holds 50 members (admins can change the number, or remove it).
--     After that, anyone who finishes setting up their profile lands on a waiting list instead of the feed.
--   * A member is counted once they finish setting up their profile, so people who start and give up
--     don't use a place. Accounts that already finished sign-up are never moved to the waiting list.
--   * Waiting-list members can't post, message, connect or join rooms (the same rules as an account on hold),
--     and don't show up in people lists or search.
--   * Admins see the waiting list (with each person's email, to contact them), let people in one by one or
--     in a batch, and change the cap. Each person let in gets a "You're in" notification.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- 1. A new account state. (Everything below that uses it is a plpgsql function, so it works in one run.)
alter type account_status add value if not exists 'waitlisted';

alter table profiles add column if not exists waitlisted_at timestamptz;

-- 2. The pilot cap: one row. cap = null means no limit.
create table if not exists pilot_settings (
  id boolean primary key default true check (id),
  cap int check (cap is null or cap > 0),
  updated_at timestamptz not null default now()
);
insert into pilot_settings (id, cap) values (true, 50) on conflict (id) do nothing;
alter table pilot_settings enable row level security;
revoke all on pilot_settings from anon, authenticated;

-- 3. When someone finishes setting up their profile and the pilot is full, put them on the waiting list.
--    Runs after profiles_username (triggers run in name order), so a member's own update can't undo it.
create or replace function pilot_waitlist_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare c int; used int;
begin
  if old.consent_at is null and new.consent_at is not null
     and new.status::text = 'active' and not new.is_admin then
    perform pg_advisory_xact_lock(hashtext('psy_pilot_cap'));  -- two sign-ups at once can't both take the last place
    select cap into c from pilot_settings where id;
    if c is not null then
      select count(*) into used from profiles
       where id <> new.id and consent_at is not null and status::text <> 'waitlisted';
      if used >= c then
        new.status := 'waitlisted';
        new.waitlisted_at := now();
        insert into notifications (user_id, kind, body, link, actor)
        select a.id, 'admin',
               trim(coalesce(new.salutation || ' ', '') || coalesce(nullif(new.full_name, ''), new.username)) || ' joined the waiting list',
               '/admin?tab=waitlist', new.id
          from profiles a where a.is_admin;
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_waitlist on profiles;
create trigger profiles_waitlist before update on profiles for each row execute function pilot_waitlist_check();

-- 4. Admin: cap, members counted and people waiting.
create or replace function pilot_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'cap', (select cap from pilot_settings where id),
    'members', (select count(*) from profiles where consent_at is not null and status::text <> 'waitlisted'),
    'waiting', (select count(*) from profiles where status::text = 'waitlisted'));
end $$;

-- 5. Admin: the waiting list, oldest first, with emails so the team can contact people.
create or replace function admin_waitlist()
returns table (id uuid, username text, salutation text, full_name text, headline text, role member_role,
               city text, country text, avatar_url text, email text, waitlisted_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
  select p.id, p.username, p.salutation, p.full_name, p.headline, p.role, p.city, p.country, p.avatar_url,
         u.email::text, coalesce(p.waitlisted_at, p.consent_at, p.created_at), p.created_at
    from profiles p left join auth.users u on u.id = p.id
   where p.status::text = 'waitlisted'
   order by coalesce(p.waitlisted_at, p.consent_at, p.created_at), p.created_at;
end $$;

-- 6. Admin: change the cap (null = no limit). Raising it does not let anyone in by itself.
create or replace function admin_set_pilot_cap(new_cap int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if new_cap is not null and new_cap < 1 then raise exception 'The cap must be at least 1'; end if;
  update pilot_settings set cap = new_cap, updated_at = now() where id;
end $$;

-- 7. Admin: let people in. Each one gets a notification (and a phone alert if they turned alerts on).
create or replace function admin_let_in(ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  with done as (
    update profiles set status = 'active', waitlisted_at = null, hold_reason = null
     where id = any(ids) and status::text = 'waitlisted'
    returning id
  ), sent as (
    insert into notifications (user_id, kind, body, link, actor)
    select id, 'admin', 'You''re in! Welcome to PsyHuddle. Tap to open your feed.', '/feed', auth.uid() from done
    returning 1
  )
  select count(*) into n from sent;
  return n;
end $$;

revoke all on function pilot_overview() from public, anon;
revoke all on function admin_waitlist() from public, anon;
revoke all on function admin_set_pilot_cap(int) from public, anon;
revoke all on function admin_let_in(uuid[]) from public, anon;
grant execute on function pilot_overview() to authenticated;
grant execute on function admin_waitlist() to authenticated;
grant execute on function admin_set_pilot_cap(int) to authenticated;
grant execute on function admin_let_in(uuid[]) to authenticated;
