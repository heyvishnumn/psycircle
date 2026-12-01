-- Fix pack 027: weekly email digest. Safe to run more than once. Also appended to schema.sql.
--   * Every Monday morning (India time) each member gets one email: new posts in the topics they follow
--     (or the week's most liked posts if they follow none), upcoming rooms, events and new job openings.
--   * Nothing new that week = no email.
--   * Members turn it off in Settings, or with the unsubscribe link at the bottom of every email.
--   * Only active members who finished sign-up get it (not on hold, not on the waiting list).
--     Blocking works both ways here too: you never see posts, rooms, events or jobs from someone you blocked.
--   * The database's timer (pg_cron + pg_net, switched on in 019) asks the app to send the emails in small
--     batches, so the free Gmail sender stays well under its daily limit.
-- Needs two settings in Vercel (Project -> Settings -> Environment Variables), then a redeploy:
--   SMTP_USER = the Gmail address that sends the sign-up codes,  SMTP_PASS = its Google app password.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists email_digest boolean not null default true;

-- Private per-member state: the unsubscribe code and which week was last sent. Only the database reads it.
create table if not exists email_digest_state (
  user_id uuid primary key references profiles on delete cascade,
  unsub_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  last_week date,                 -- Monday of the last week a digest was handled for this member
  last_sample_at timestamptz      -- last "email me a sample" from Settings (once every 10 minutes)
);
alter table email_digest_state enable row level security;
revoke all on email_digest_state from anon, authenticated;

create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('digest_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psycircle.vercel.app') on conflict do nothing;

-- One member's digest content as JSON (posts, rooms, events, jobs). Empty lists when nothing is new.
create or replace function digest_content(uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare follows text[]; ps jsonb; rs jsonb; es jsonb; js jsonb; post_total int;
begin
  select coalesce(array_agg(topic), '{}') into follows from topic_follows where user_id = uid;

  with cand as (
    select p.id, p.body, p.topic, p.created_at, p.author,
           (select count(*) from post_likes l where l.post_id = p.id) as likes,
           (select count(*) from post_helpful h where h.post_id = p.id) as helpful,
           (select count(*) from comments c where c.post_id = p.id) as comments
      from posts p join profiles a on a.id = p.author
     where p.created_at > now() - interval '7 days'
       and p.author <> uid and a.status = 'active'
       and (cardinality(follows) = 0 or p.topic = any(follows))
       and not blocked_between(p.author, uid)
  )
  select (select count(*) from cand),
         coalesce(jsonb_agg(x order by x.score desc, x.created_at desc), '[]')
    into post_total, ps
    from (select c.id, left(regexp_replace(c.body, '\s+', ' ', 'g'), 220) as body,
                 length(c.body) > 220 as more, c.created_at, c.likes, c.helpful, c.comments,
                 c.likes + 2 * c.helpful + c.comments as score,
                 coalesce(t.name, 'General') as topic,
                 trim(coalesce(a.salutation || ' ', '') || a.full_name) as author, a.role::text as role
            from cand c join profiles a on a.id = c.author left join topics t on t.slug = c.topic
           order by c.likes + 2 * c.helpful + c.comments desc, c.created_at desc limit 5) x;

  select coalesce(jsonb_agg(x order by x.starts_at), '[]') into rs from (
    select s.id, s.title, s.starts_at, s.duration_min, s.is_private,
           trim(coalesce(h.salutation || ' ', '') || h.full_name) as host,
           (select count(*) from scheduled_room_rsvps r where r.sroom_id = s.id) as going
      from scheduled_rooms s join profiles h on h.id = s.host
     where s.cancelled_at is null and s.room_id is null
       and s.starts_at between now() + interval '1 hour' and now() + interval '8 days'
       and h.status = 'active' and not blocked_between(s.host, uid)
       and (not s.is_private or s.host = uid or exists (select 1 from scheduled_room_invites i where i.sroom_id = s.id and i.user_id = uid))
     order by s.starts_at limit 4) x;

  select coalesce(jsonb_agg(x order by x.starts_at), '[]') into es from (
    select e.id, e.title, e.kind, e.starts_at, e.time_zone, e.format, e.city, e.is_free, e.organiser
      from events e join profiles h on h.id = e.host
     where not e.hidden and e.starts_at between now() + interval '1 hour' and now() + interval '15 days'
       and h.status = 'active' and not blocked_between(e.host, uid)
     order by e.starts_at limit 3) x;

  select coalesce(jsonb_agg(x order by x.created_at desc), '[]') into js from (
    select j.id, j.title, j.organisation, j.job_type, j.workplace, j.city, j.country, j.created_at
      from job_posts j join profiles h on h.id = j.poster
     where j.open and not j.hidden and j.created_at > now() - interval '7 days'
       and (j.closes_on is null or j.closes_on >= current_date)
       and j.poster <> uid and h.status = 'active' and not blocked_between(j.poster, uid)
     order by j.created_at desc limit 4) x;

  return jsonb_build_object('posts', ps, 'post_total', post_total, 'follows_topics', cardinality(follows) > 0,
                            'rooms', rs, 'events', es, 'jobs', js);
end $$;
revoke execute on function digest_content(uuid) from public, anon, authenticated;

-- The app's server calls this (with the secret key) to collect the next batch of digests to send.
-- Each member is handed out once a week; if sending fails the app calls digest_send_failed to retry later.
create or replace function claim_email_digests(k text, lim int default 20)
returns table (user_id uuid, email text, name text, unsub_token text, content jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare wk date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date; r record; c jsonb;
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  for r in
    select p.id, u.email, coalesce(nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''), p.username) as nm
      from profiles p join auth.users u on u.id = p.id
      left join email_digest_state s on s.user_id = p.id
     where p.email_digest and p.status = 'active' and p.consent_at is not null
       and u.email is not null and u.email like '%@%'
       and (s.last_week is null or s.last_week < wk)
     order by p.created_at
     limit least(greatest(coalesce(lim, 20), 1), 50)
     for update of p skip locked
  loop
    insert into email_digest_state (user_id, last_week) values (r.id, wk)
      on conflict on constraint email_digest_state_pkey do update set last_week = excluded.last_week;
    c := digest_content(r.id);
    -- Nothing new this week: skip quietly.
    if jsonb_array_length(c->'posts') + jsonb_array_length(c->'rooms') + jsonb_array_length(c->'events') + jsonb_array_length(c->'jobs') = 0 then
      continue;
    end if;
    user_id := r.id; email := r.email; name := r.nm; content := c;
    select s.unsub_token into unsub_token from email_digest_state s where s.user_id = r.id;
    return next;
  end loop;
end $$;
revoke execute on function claim_email_digests(text, int) from public;
grant execute on function claim_email_digests(text, int) to anon, authenticated;

create or replace function digest_send_failed(k text, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  update email_digest_state set last_week = null where user_id = uid;
end $$;
revoke execute on function digest_send_failed(text, uuid) from public;
grant execute on function digest_send_failed(text, uuid) to anon, authenticated;

-- "Email me a sample now" in Settings: the signed-in member's own digest, at most once every 10 minutes.
create or replace function my_digest_sample() returns table (email text, name text, unsub_token text, content jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare uid uuid := auth.uid(); last timestamptz;
begin
  if uid is null or not is_active() then raise exception 'Only active members can get the digest.'; end if;
  insert into email_digest_state (user_id) values (uid) on conflict on constraint email_digest_state_pkey do nothing;
  select s.last_sample_at into last from email_digest_state s where s.user_id = uid for update;
  if last is not null and last > now() - interval '10 minutes' then
    raise exception 'A sample was sent a few minutes ago. Please check your inbox (and spam folder).';
  end if;
  update email_digest_state s set last_sample_at = now() where s.user_id = uid;
  return query
    select u.email::text, coalesce(nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''), p.username),
           s.unsub_token, digest_content(uid)
      from profiles p join auth.users u on u.id = p.id join email_digest_state s on s.user_id = p.id
     where p.id = uid;
end $$;
revoke execute on function my_digest_sample() from public, anon;
grant execute on function my_digest_sample() to authenticated;

-- Unsubscribe link (works without signing in). sub = false turns the digest off, true turns it back on.
-- Returns the member's first name for the page, or null for an unknown link.
create or replace function digest_set_by_token(t text, sub boolean) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text;
begin
  if t is null or length(t) < 20 then return null; end if;
  select user_id into uid from email_digest_state where unsub_token = t;
  if uid is null then return null; end if;
  update profiles set email_digest = coalesce(sub, false) where id = uid returning coalesce(nullif(split_part(full_name, ' ', 1), ''), username) into nm;
  return nm;
end $$;
revoke execute on function digest_set_by_token(text, boolean) from public;
grant execute on function digest_set_by_token(text, boolean) to anon, authenticated;

-- The timer: on Monday mornings, while anyone is still due this week, ask the app to send a batch.
create or replace function email_digest_tick() returns int
language plpgsql security definer set search_path = public as $$
declare wk date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date; due int; cfg_url text; cfg_key text;
begin
  select count(*) into due
    from profiles p left join email_digest_state s on s.user_id = p.id
   where p.email_digest and p.status = 'active' and p.consent_at is not null
     and (s.last_week is null or s.last_week < wk);
  if due > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select value into cfg_url from app_private where name = 'app_url';
    select value into cfg_key from app_private where name = 'digest_key';
    begin
      perform net.http_post(url := rtrim(cfg_url, '/') || '/api/email-digest',
                            body := jsonb_build_object('key', cfg_key),
                            headers := '{"Content-Type": "application/json"}'::jsonb,
                            timeout_milliseconds := 60000);
    exception when others then null;
    end;
  end if;
  return due;
end $$;
revoke execute on function email_digest_tick() from public, anon, authenticated;

-- Every 10 minutes on Mondays from 9:30 AM to 2:50 PM India time (04:00-09:50 UTC). Each run sends up to 20,
-- so 50 members are done in the first half hour, and Gmail's ~500 a day limit is never near.
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-email-digest', '*/10 4-9 * * 1', 'select public.email_digest_tick()');
exception when others then raise notice 'Digest schedule not set: %', sqlerrm; end $$;

-- The digest links and the timer use app_url. If the site has moved, point them at it:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';
-- To stop the weekly digest for everyone:   select cron.unschedule('psyhuddle-email-digest');
