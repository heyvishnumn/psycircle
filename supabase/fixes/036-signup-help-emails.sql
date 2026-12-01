-- Fix pack 036: help emails for people who started signing up but didn't finish. Safe to run more than once.
-- Also appended to schema.sql. Run it after 027 (weekly digest), which set up the Gmail sender and app_url.
--
--   * Someone counts as "stuck" when they started an account but never reached "Enter PsyHuddle", at one of
--     three steps:  code     = asked for a sign-up code but never verified it
--                   password = verified the code but never chose their name and password
--                   profile  = has an account (email or LinkedIn) but never finished "Set up your profile"
--     People on the waiting list or on hold are never emailed: they already finished sign-up.
--   * About 3 hours after their last sign-up activity they get ONE friendly email with a step-by-step guide,
--     and at most ONE follow-up 3 days later. Never more than that automatically, and only for sign-ups
--     started in the last 14 days. Emails go out between 9 AM and 9 PM India time.
--   * Every email asks "Where did you get stuck?" (one tap), and replies go to the team's Gmail.
--   * Every email has "Stop these emails" and "Delete my details" links that work without signing in.
--   * Admin > Sign-ups lists everyone who is stuck, which step, what they told us, and has a
--     "Send help email" button (also for people who got stuck before this was switched on).
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- Needed from 027; created here too in case 027 was skipped.
create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('digest_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psycircle.vercel.app') on conflict do nothing;

-- Private: one row per person we've emailed (or who answered). Only the database and admins (via functions) read it.
create table if not exists signup_nudges (
  user_id uuid primary key references profiles on delete cascade,
  token text not null unique default encode(gen_random_bytes(18), 'hex'),
  sent_count int not null default 0,          -- help emails sent so far (automatic + by an admin)
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  last_step text,                             -- step they were at when the last email went out
  sending_at timestamptz,                     -- an email is on its way (stops double sends)
  opted_out_at timestamptz,                   -- pressed "Stop these emails"
  reason text,                                -- what they picked under "Where did you get stuck?"
  note text,                                  -- anything they typed
  answered_at timestamptz
);
alter table signup_nudges enable row level security;
revoke all on signup_nudges from anon, authenticated;

-- Which sign-up step someone stopped at, or null when they finished (or there's nothing to help with).
create or replace function signup_stuck_step(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.consent_at is not null or p.status <> 'active' then null
    when u.email_confirmed_at is null and u.confirmed_at is null and coalesce(p.signup_method, 'email') = 'email' then 'code'
    when coalesce(p.signup_method, 'email') = 'email' and coalesce(u.encrypted_password, '') = '' then 'password'
    else 'profile'
  end
  from profiles p join auth.users u on u.id = p.id
  where p.id = uid;
$$;
revoke execute on function signup_stuck_step(uuid) from public, anon, authenticated;

-- One person's details for the email.
create or replace function signup_nudge_row(uid uuid)
returns table (user_id uuid, email text, name text, step text, token text, sent_count int, started_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, u.email::text, nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''),
         signup_stuck_step(p.id), n.token, n.sent_count, u.created_at
    from profiles p join auth.users u on u.id = p.id join signup_nudges n on n.user_id = p.id
   where p.id = uid;
$$;
revoke execute on function signup_nudge_row(uuid) from public, anon, authenticated;

-- Who is due an automatic email right now. Waits 3 hours after their last sign-up activity (sending a code,
-- verifying, setting a password all count), so nobody gets emailed while they are still filling things in.
create or replace function signup_nudges_due() returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id
    from profiles p join auth.users u on u.id = p.id
    left join signup_nudges n on n.user_id = p.id
   where p.consent_at is null and p.status = 'active'
     and u.email is not null and u.email like '%@%'
     and u.created_at > now() - interval '14 days'
     and greatest(u.created_at, coalesce(u.updated_at, u.created_at), coalesce(u.last_sign_in_at, u.created_at)) < now() - interval '3 hours'
     and (n.user_id is null or (n.opted_out_at is null and (n.sending_at is null or n.sending_at < now() - interval '15 minutes')))
     and (coalesce(n.sent_count, 0) = 0
          or (n.sent_count = 1 and n.last_sent_at < now() - interval '3 days'))
     and signup_stuck_step(p.id) is not null;
$$;
revoke execute on function signup_nudges_due() from public, anon, authenticated;

-- The app's server calls this (with the secret key) to collect the next batch of help emails.
create or replace function claim_signup_nudges(k text, lim int default 10)
returns table (user_id uuid, email text, name text, step text, token text, sent_count int, started_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare uid uuid;
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  for uid in select d from signup_nudges_due() d limit least(greatest(coalesce(lim, 10), 1), 25) loop
    insert into signup_nudges (user_id) values (uid) on conflict on constraint signup_nudges_pkey do nothing;
    update signup_nudges n set sending_at = now(), sent_count = n.sent_count + 1, last_sent_at = now(),
           first_sent_at = coalesce(n.first_sent_at, now()), last_step = signup_stuck_step(uid)
     where n.user_id = uid;
    return query select * from signup_nudge_row(uid);
  end loop;
end $$;
revoke execute on function claim_signup_nudges(text, int) from public;
grant execute on function claim_signup_nudges(text, int) to anon, authenticated;

-- After an email goes out (ok = true) or fails (ok = false: undo the count so it is tried again later).
-- Callable by the server with the secret key, or by an admin for the "Send help email" button.
create or replace function signup_nudge_done(k text, uid uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_admin() or (k is not null and k = coalesce((select value from app_private where name = 'digest_key'), ''))) then return; end if;
  if ok then
    update signup_nudges set sending_at = null where user_id = uid;
  else
    update signup_nudges set sending_at = null, sent_count = greatest(sent_count - 1, 0),
           first_sent_at = case when sent_count <= 1 then null else first_sent_at end,
           last_sent_at = case when sent_count <= 1 then null else last_sent_at end
     where user_id = uid;
  end if;
end $$;
revoke execute on function signup_nudge_done(text, uuid, boolean) from public;
grant execute on function signup_nudge_done(text, uuid, boolean) to anon, authenticated;

-- Admin > Sign-ups: everyone who started in the last 90 days and hasn't finished.
create or replace function admin_stuck_signups()
returns table (user_id uuid, email text, full_name text, signup_method text, step text, started_at timestamptz,
               last_activity timestamptz, sent_count int, last_sent_at timestamptz, opted_out boolean,
               reason text, note text, answered_at timestamptz, next_auto_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
    select p.id, u.email::text, nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''), coalesce(p.signup_method, 'email'),
           signup_stuck_step(p.id), u.created_at,
           greatest(u.created_at, coalesce(u.updated_at, u.created_at), coalesce(u.last_sign_in_at, u.created_at)),
           coalesce(n.sent_count, 0), n.last_sent_at, n.opted_out_at is not null, n.reason, n.note, n.answered_at,
           case
             when n.opted_out_at is not null or u.created_at < now() - interval '14 days' then null
             when coalesce(n.sent_count, 0) = 0 then greatest(u.created_at, coalesce(u.updated_at, u.created_at), coalesce(u.last_sign_in_at, u.created_at)) + interval '3 hours'
             when n.sent_count = 1 and n.last_sent_at + interval '3 days' < u.created_at + interval '14 days' then n.last_sent_at + interval '3 days'
           end
      from profiles p join auth.users u on u.id = p.id
      left join signup_nudges n on n.user_id = p.id
     where p.consent_at is null and p.status = 'active' and u.created_at > now() - interval '90 days'
       and signup_stuck_step(p.id) is not null
     order by coalesce(n.answered_at, u.created_at) desc;
end $$;
revoke execute on function admin_stuck_signups() from public, anon;
grant execute on function admin_stuck_signups() to authenticated;

-- Admin > Sign-ups > "Send help email": claims one email for this person (not more than once in 10 minutes,
-- never to someone who pressed "Stop these emails" or who has finished signing up).
create or replace function admin_claim_signup_nudge(uid uuid)
returns table (user_id uuid, email text, name text, step text, token text, sent_count int, started_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare n signup_nudges;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if signup_stuck_step(uid) is null then raise exception 'This person has already finished signing up.'; end if;
  insert into signup_nudges (user_id) values (uid) on conflict on constraint signup_nudges_pkey do nothing;
  select * into n from signup_nudges s where s.user_id = uid for update;
  if n.opted_out_at is not null then raise exception 'They asked not to get these emails.'; end if;
  if n.last_sent_at is not null and n.last_sent_at > now() - interval '10 minutes' then
    raise exception 'A help email went to them a few minutes ago.';
  end if;
  update signup_nudges s set sending_at = now(), sent_count = s.sent_count + 1, last_sent_at = now(),
         first_sent_at = coalesce(s.first_sent_at, now()), last_step = signup_stuck_step(uid)
   where s.user_id = uid;
  return query select * from signup_nudge_row(uid);
end $$;
revoke execute on function admin_claim_signup_nudge(uuid) from public, anon;
grant execute on function admin_claim_signup_nudge(uuid) to authenticated;

-- ---------- The help page linked from the email (works without signing in, by the private code) ----------

-- What the page needs: first name, step, a masked email, and what they already told us.
create or replace function signup_help_info(t text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if t is null or length(t) < 20 then return null; end if;
  select n.*, u.email::text as email, p.full_name, p.consent_at, signup_stuck_step(n.user_id) as step
    into r from signup_nudges n join profiles p on p.id = n.user_id join auth.users u on u.id = n.user_id
   where n.token = t;
  if not found then return null; end if;
  return jsonb_build_object(
    'name', nullif(split_part(trim(coalesce(r.full_name, '')), ' ', 1), ''),
    'step', r.step, 'done', r.consent_at is not null,
    'email', regexp_replace(r.email, '^(.)[^@]*(.@)', '\1•••\2'),
    'opted_out', r.opted_out_at is not null, 'reason', r.reason, 'note', r.note);
end $$;
revoke execute on function signup_help_info(text) from public;
grant execute on function signup_help_info(text) to anon, authenticated;

-- "Where did you get stuck?" One tap in the email saves the reason; the page can add a note.
-- Admins get one bell notification the first time someone answers.
create or replace function signup_help_answer(t text, why text, extra text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid; first boolean;
begin
  if t is null or length(t) < 20 then return false; end if;
  if why is not null and why not in ('no_code','code_failed','password','profile','not_sure','other') then why := 'other'; end if;
  select user_id, answered_at is null into uid, first from signup_nudges where token = t;
  if uid is null then return false; end if;
  update signup_nudges set reason = coalesce(why, reason), note = coalesce(nullif(left(trim(extra), 1000), ''), note), answered_at = now()
   where user_id = uid;
  if first then
    insert into notifications (user_id, kind, body, link)
    select a.id, 'admin', 'Someone who got stuck at sign-up told us why. See Admin > Sign-ups.', '/admin?tab=signups'
      from profiles a where a.is_admin;
  end if;
  return true;
end $$;
revoke execute on function signup_help_answer(text, text, text) from public;
grant execute on function signup_help_answer(text, text, text) to anon, authenticated;

-- "Stop these emails" (stop = true) or "Keep sending" (stop = false).
create or replace function signup_help_optout(t text, stop boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if t is null or length(t) < 20 then return false; end if;
  update signup_nudges set opted_out_at = case when coalesce(stop, true) then now() end where token = t;
  return found;
end $$;
revoke execute on function signup_help_optout(text, boolean) from public;
grant execute on function signup_help_optout(text, boolean) to anon, authenticated;

-- "Delete my details": removes the unfinished account and everything with it. Only for unfinished
-- sign-ups; members who finished delete their account from Settings instead.
create or replace function signup_help_delete(t text) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if t is null or length(t) < 20 then return false; end if;
  select n.user_id into uid from signup_nudges n join profiles p on p.id = n.user_id where n.token = t and p.consent_at is null;
  if uid is null then return false; end if;
  delete from auth.users where id = uid;
  return true;
end $$;
revoke execute on function signup_help_delete(text) from public;
grant execute on function signup_help_delete(text) to anon, authenticated;

-- ---------- The timer ----------
-- Every 15 minutes: if anyone is due and it's between 9 AM and 9 PM in India, ask the app to send a batch.
create or replace function signup_nudge_tick() returns int
language plpgsql security definer set search_path = public as $$
declare due int; hr int := extract(hour from now() at time zone 'Asia/Kolkata'); cfg_url text; cfg_key text;
begin
  if hr < 9 or hr >= 21 then return 0; end if;
  select count(*) into due from signup_nudges_due();
  if due > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select value into cfg_url from app_private where name = 'app_url';
    select value into cfg_key from app_private where name = 'digest_key';
    begin
      perform net.http_post(url := rtrim(cfg_url, '/') || '/api/signup-help',
                            body := jsonb_build_object('key', cfg_key),
                            headers := '{"Content-Type": "application/json"}'::jsonb,
                            timeout_milliseconds := 60000);
    exception when others then null;
    end;
  end if;
  return due;
end $$;
revoke execute on function signup_nudge_tick() from public, anon, authenticated;

do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-signup-help', '*/15 * * * *', 'select public.signup_nudge_tick()');
exception when others then raise notice 'Sign-up help schedule not set: %', sqlerrm; end $$;

-- To see who is stuck right now:            select * from signup_nudges_due();
-- To stop the automatic emails for everyone: select cron.unschedule('psyhuddle-signup-help');
-- Links in the emails use app_url. If the site has moved:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';
