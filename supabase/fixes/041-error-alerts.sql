-- Fix pack 041: crash and error alerts. Safe to run more than once. Run it after 036 (uses app_private).
--
--   * When something breaks in the app (on a phone or computer) or on the server, the app records it here.
--   * Errors with the same message are grouped, with a count, first/last seen, the page and the browser.
--   * Privacy (DPDP): no names, emails, user ids, message text or post text are stored. Before saving, email
--     addresses, phone numbers, ids, tokens, long numbers and quoted text are blanked out, page links lose
--     everything after "?", and profile links (/u/<name>) are shortened to /u/…. Only whether the person was
--     signed in (yes/no) is kept. Single occurrences are deleted after 30 days.
--   * Admins get ONE email when a new kind of error appears, or when one marked "Fixed" comes back.
--     Never more than one email per error type per hour, and new errors from the same hour arrive in one email.
--   * Admin > Errors lists them, with "Mark fixed", "Mute" (no emails) and "Delete".
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('digest_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psycircle.vercel.app') on conflict do nothing;

-- One row per kind of error.
create table if not exists error_groups (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  source text not null check (source in ('browser', 'server')),
  message text not null,
  stack text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  count int not null default 1,
  last_path text,
  last_browser text,
  first_release text,
  last_release text,
  status text not null default 'open' check (status in ('open', 'fixed', 'muted')),
  fixed_at timestamptz,
  alert_pending boolean not null default true,   -- an email should go out
  last_alert_at timestamptz,
  alerts_sent int not null default 0
);
create index if not exists error_groups_last_seen on error_groups (last_seen desc);

-- Each time it happened (kept 30 days, at most 100 per error type per hour).
create table if not exists error_events (
  id bigserial primary key,
  group_id uuid not null references error_groups on delete cascade,
  at timestamptz not null default now(),
  path text,
  browser text,
  release text,
  signed_in boolean not null default false
);
create index if not exists error_events_group_at on error_events (group_id, at desc);
create index if not exists error_events_at on error_events (at);

alter table error_groups enable row level security;
alter table error_events enable row level security;
revoke all on error_groups, error_events from anon;
do $$ begin
  drop policy if exists "admins read" on error_groups;
  drop policy if exists "admins update" on error_groups;
  drop policy if exists "admins delete" on error_groups;
  drop policy if exists "admins read" on error_events;
  create policy "admins read" on error_groups for select to authenticated using (is_admin());
  create policy "admins update" on error_groups for update to authenticated using (is_admin()) with check (is_admin());
  create policy "admins delete" on error_groups for delete to authenticated using (is_admin());
  create policy "admins read" on error_events for select to authenticated using (is_admin());
end $$;

-- Blanks out anything personal in an error message or stack.
create or replace function error_scrub(t text, maxlen int) returns text
language sql immutable as $$
  select left(trim(
    regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
      coalesce(t, ''),
      '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '<email>', 'g'),
      '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', '<id>', 'g'),
      'eyJ[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*', '<token>', 'g'),
      '[A-Za-z0-9_-]{32,}', '<key>', 'g'),
      '(^|[^[:alnum:]_.])\+?\d[\d \-]{5,}\d(?![[:alnum:]_])', '\1<number>', 'g'),
      '=\([^)]*\)', '=(…)', 'g'),
      '"[^"\n]{16,}"', '"…"', 'g')), maxlen);
$$;

-- Page link without anything after ? or #, and without member names.
create or replace function error_path(p text) returns text
language sql immutable as $$
  select nullif(left(regexp_replace(regexp_replace(error_scrub(split_part(split_part(coalesce(p, ''), '?', 1), '#', 1), 200),
    '^/(u|invite)/[^/]+', '/\1/…'), '^https?://[^/]+', ''), 200), '');
$$;

-- Asks the app to send any pending alert email now (pg_net sends it after this transaction finishes).
create or replace function error_alert_kick() returns void
language plpgsql security definer set search_path = public as $$
declare cfg_url text; cfg_key text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then return; end if;
  select value into cfg_url from app_private where name = 'app_url';
  select value into cfg_key from app_private where name = 'digest_key';
  if cfg_url is null or cfg_key is null then return; end if;
  begin
    perform net.http_post(url := rtrim(cfg_url, '/') || '/api/errors/alert',
                          body := jsonb_build_object('key', cfg_key),
                          headers := '{"Content-Type": "application/json"}'::jsonb,
                          timeout_milliseconds := 30000);
  exception when others then null;
  end;
end $$;
revoke execute on function error_alert_kick() from public, anon, authenticated;

-- The app calls this when something breaks. Anyone can call it (crashes happen before sign-in too),
-- so it cleans everything it is given and has flood limits.
create or replace function log_app_error(src text, msg text, stk text default null, pth text default null,
                                         brw text default null, rel text default null) returns void
language plpgsql security definer set search_path = public as $$
declare m text; fp text; gid uuid; is_new boolean; st text; pend boolean;
begin
  if src is null or src not in ('browser', 'server') then return; end if;
  m := error_scrub(msg, 300);
  if m = '' then return; end if;
  -- Flood limits: 2,000 records an hour in total, and 30 new kinds of error an hour.
  if (select count(*) from error_events where at > now() - interval '1 hour') >= 2000 then return; end if;
  fp := md5(src || '|' || m);
  if not exists (select 1 from error_groups where fingerprint = fp)
     and (select count(*) from error_groups where first_seen > now() - interval '1 hour') >= 30 then return; end if;

  insert into error_groups as e (fingerprint, source, message, stack, last_path, last_browser, first_release, last_release)
  values (fp, src, m, nullif(error_scrub(regexp_replace(stk, '\?[^\s):]*', '', 'g'), 2000), ''), error_path(pth), nullif(left(brw, 80), ''), nullif(left(rel, 12), ''), nullif(left(rel, 12), ''))
  on conflict (fingerprint) do update set
    count = e.count + 1, last_seen = now(),
    last_path = coalesce(excluded.last_path, e.last_path),
    last_browser = coalesce(excluded.last_browser, e.last_browser),
    last_release = coalesce(excluded.last_release, e.last_release),
    stack = coalesce(excluded.stack, e.stack),
    -- A "fixed" error that comes back is opened again and emailed again.
    alert_pending = e.alert_pending or e.status = 'fixed',
    fixed_at = case when e.status = 'fixed' then null else e.fixed_at end,
    status = case when e.status = 'fixed' then 'open' else e.status end
  returning id, (xmax = 0), status, alert_pending into gid, is_new, st, pend;

  if (select count(*) from error_events where group_id = gid and at > now() - interval '1 hour') < 100 then
    insert into error_events (group_id, path, browser, release, signed_in)
    values (gid, error_path(pth), nullif(left(brw, 80), ''), nullif(left(rel, 12), ''), auth.uid() is not null);
  end if;

  -- Ask for the email straight away, at most once every 30 seconds (the timer below picks up anything missed).
  if pend and st <> 'muted' and coalesce((select last_alert_at < now() - interval '1 hour' from error_groups where id = gid), true)
     and coalesce((select value::timestamptz < now() - interval '30 seconds' from app_private where name = 'error_last_kick'), true) then
    insert into app_private (name, value) values ('error_last_kick', now()::text)
      on conflict (name) do update set value = excluded.value;
    perform error_alert_kick();
  end if;
end $$;
revoke execute on function log_app_error(text, text, text, text, text, text) from public;
grant execute on function log_app_error(text, text, text, text, text, text) to anon, authenticated;

-- The app's server calls this (with the secret key) to collect errors that need an email, and who to send it to.
-- At most one email per error type per hour, and at most 20 alert emails an hour overall.
create or replace function claim_error_alerts(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare picked jsonb; ids uuid[]; recipients jsonb;
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return null; end if;
  if (select count(*) from error_groups where last_alert_at > now() - interval '1 hour') >= 20 then return null; end if;
  select array_agg(id) into ids from (
    select id from error_groups
     where alert_pending and status <> 'muted' and (last_alert_at is null or last_alert_at < now() - interval '1 hour')
     order by first_seen limit 10 for update skip locked) x;
  if ids is null then return null; end if;
  update error_groups set alert_pending = false, last_alert_at = now(), alerts_sent = alerts_sent + 1 where id = any(ids);
  select jsonb_agg(jsonb_build_object('id', g.id, 'source', g.source, 'message', g.message, 'stack', left(g.stack, 900),
           'count', g.count, 'first_seen', g.first_seen, 'last_seen', g.last_seen, 'path', g.last_path,
           'browser', g.last_browser, 'release', g.last_release, 'returned', g.alerts_sent > 1) order by g.first_seen)
    into picked from error_groups g where g.id = any(ids);
  select coalesce(jsonb_agg(distinct u.email), '[]'::jsonb) into recipients
    from profiles p join auth.users u on u.id = p.id
   where p.is_admin and p.status = 'active' and u.email like '%@%';
  return jsonb_build_object('errors', picked, 'to', recipients);
end $$;
revoke execute on function claim_error_alerts(text) from public;
grant execute on function claim_error_alerts(text) to anon, authenticated;

-- If the email couldn't be sent, put the errors back so the timer tries again.
create or replace function error_alerts_failed(k text, ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  update error_groups set alert_pending = true, last_alert_at = null, alerts_sent = greatest(alerts_sent - 1, 0) where id = any(ids);
end $$;
revoke execute on function error_alerts_failed(text, uuid[]) from public;
grant execute on function error_alerts_failed(text, uuid[]) to anon, authenticated;

-- Admin > Errors: mark fixed / mute / open again. Muting also cancels a pending email.
create or replace function set_error_status(gid uuid, st text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if st not in ('open', 'fixed', 'muted') then raise exception 'Unknown status'; end if;
  update error_groups set status = st,
         fixed_at = case when st = 'fixed' then now() else null end,
         alert_pending = case when st = 'open' then alert_pending else false end
   where id = gid;
end $$;
revoke execute on function set_error_status(uuid, text) from public, anon;
grant execute on function set_error_status(uuid, text) to authenticated;

-- Admin > Errors: how many times each error happened in the last 24 hours and 7 days.
create or replace function admin_error_recent() returns table (group_id uuid, day int, week int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query select e.group_id, (count(*) filter (where e.at > now() - interval '1 day'))::int, count(*)::int
    from error_events e where e.at > now() - interval '7 days' group by e.group_id;
end $$;
revoke execute on function admin_error_recent() from public, anon;
grant execute on function admin_error_recent() to authenticated;

-- ---------- The timer ----------
-- Every 15 minutes: send alerts that had to wait (the hourly limit, or an email that failed),
-- and delete single occurrences older than 30 days.
create or replace function error_alert_tick() returns int
language plpgsql security definer set search_path = public as $$
declare due int;
begin
  delete from error_events where at < now() - interval '30 days';
  select count(*) into due from error_groups
   where alert_pending and status <> 'muted' and (last_alert_at is null or last_alert_at < now() - interval '1 hour');
  if due > 0 then perform error_alert_kick(); end if;
  return due;
end $$;
revoke execute on function error_alert_tick() from public, anon, authenticated;

do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-error-alerts', '*/15 * * * *', 'select public.error_alert_tick()');
exception when others then raise notice 'Error alert schedule not set: %', sqlerrm; end $$;

-- Emails go to every active admin's sign-in email. To also send them elsewhere, set ERROR_ALERT_TO in Vercel
-- (comma-separated). To stop the timer: select cron.unschedule('psyhuddle-error-alerts');
-- Alerts use app_url. If the site has moved:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';
