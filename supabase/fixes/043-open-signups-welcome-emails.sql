-- Fix pack 043: PsyHuddle leaves the pilot (December 2026). Safe to run more than once. Run after 023.
--   * Removes the member cap, so every new sign-up goes straight in. Admins can still set a cap again
--     in Admin > Waiting list if sign-ups ever outgrow the free plans.
--   * Nobody is let in by this file. Open Admin > Waiting list, tap "Select all", then "Let in": each
--     person gets the in-app "You're in" notification AND a welcome email (sent by the app, through Gmail).
--   * welcome_emails remembers who got the welcome email, so nobody gets it twice.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- 1. No cap.
update pilot_settings set cap = null, updated_at = now() where id;

-- 2. Who has had the welcome email (one row per person, removed with their account).
create table if not exists welcome_emails (
  user_id uuid primary key references profiles(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table welcome_emails enable row level security;
revoke all on welcome_emails from anon, authenticated;

-- 3. Admin: claim the welcome email for people just let in. Returns only people who are now in and
--    haven't had it yet, and marks them so a second tap can't send it twice.
create or replace function admin_claim_welcome_emails(ids uuid[])
returns table (user_id uuid, email text, name text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
  with claimed as (
    insert into welcome_emails (user_id)
    select p.id from profiles p
     where p.id = any(ids[1:200]) and p.status::text = 'active' and p.consent_at is not null
    on conflict (user_id) do nothing
    returning welcome_emails.user_id
  )
  select c.user_id, u.email::text,
         trim(coalesce(p.salutation || ' ', '') || coalesce(nullif(p.full_name, ''), p.username))
    from claimed c join profiles p on p.id = c.user_id join auth.users u on u.id = c.user_id
   where u.email is not null;
end $$;

-- 4. Admin: if the email could not be sent, forget the claim so it can be tried again.
create or replace function admin_release_welcome_email(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  delete from welcome_emails where user_id = uid;
end $$;

revoke all on function admin_claim_welcome_emails(uuid[]) from public, anon;
revoke all on function admin_release_welcome_email(uuid) from public, anon;
grant execute on function admin_claim_welcome_emails(uuid[]) to authenticated;
grant execute on function admin_release_welcome_email(uuid) to authenticated;

-- 5. The launch welcome post (from fix 026) said "a small pilot of 50 members". Update its wording.
update posts set body = replace(body,
  'We''re starting as a small pilot of 50 members so we can listen closely and fix things fast.',
  'We''re small and growing, so we listen closely and fix things fast.')
 where body like '%small pilot of 50 members%';

-- Check: cap should be empty (null), and waiting shows how many people to let in.
select (select cap from pilot_settings where id) as cap,
       (select count(*) from profiles where status::text = 'waitlisted') as waiting;
