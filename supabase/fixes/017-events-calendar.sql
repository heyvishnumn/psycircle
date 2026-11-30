-- Fix pack 017: events calendar (webinars, workshops, conferences). Safe to run more than once. Also appended to schema.sql.
-- Members post events, others browse upcoming ones and tap "I'm going" (with an optional reminder).
-- Blocking hides events both ways. Anyone can report an event as spam or misleading; 3 reports from
-- members who joined 7+ days ago hide it until an admin looks. Members on hold can't post or join.

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references profiles on delete cascade,
  title text not null check (length(trim(title)) between 3 and 140),
  description text not null default '' check (length(description) <= 3000),
  kind text not null default 'webinar' check (kind in ('webinar','workshop','conference','talk','other')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  time_zone text not null default 'Asia/Kolkata',          -- the zone the host entered the time in
  format text not null default 'online' check (format in ('online','in_person','hybrid')),
  venue text check (length(venue) <= 200),
  city text check (length(city) <= 80),
  country text check (length(country) <= 80),
  link text check (link is null or link ~* '^https?://'),
  topics text[] not null default '{}',
  is_free boolean not null default true,
  cost_note text check (length(cost_note) <= 140),
  organiser text check (length(organiser) <= 120),
  going_count int not null default 0,
  hidden boolean not null default false,                    -- hidden after reports, until an admin decides
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  check (format = 'online' or coalesce(city, venue) is not null)
);
create index if not exists events_starts_idx on events (starts_at);

create table if not exists event_going (
  event_id uuid not null references events on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  remind text not null default 'none' check (remind in ('none','1h','1d')),
  reminded boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index if not exists event_going_user_idx on event_going (user_id);

create table if not exists event_reports (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  reporter uuid not null references profiles on delete cascade,
  reason text not null,
  note text check (length(note) <= 1000),
  status text not null default 'open' check (status in ('open','dismissed')),
  created_at timestamptz not null default now(),
  unique (event_id, reporter)
);

alter table events enable row level security;
alter table event_going enable row level security;
alter table event_reports enable row level security;
grant select, insert, update, delete on events, event_going to authenticated;
grant select, insert, update on event_reports to authenticated;
-- going_count and hidden are kept by the database, not by members.
revoke update on events from authenticated;
grant update (title, description, kind, starts_at, ends_at, time_zone, format, venue, city, country, link, topics, is_free, cost_note, organiser) on events to authenticated;
grant update (hidden) on events to authenticated;  -- the row rule below lets only admins change it

-- Events: hidden both ways between members who blocked each other. Reported-hidden events show only to the host and admins.
drop policy if exists "read" on events;
create policy "read" on events for select to authenticated using (
  not blocked_between(auth.uid(), host) and (not hidden or host = auth.uid() or is_admin()));
drop policy if exists "create" on events;
create policy "create" on events for insert to authenticated with check (host = auth.uid() and is_active() and not hidden and going_count = 0);
drop policy if exists "edit own" on events;
create policy "edit own" on events for update to authenticated using (host = auth.uid() or is_admin()) with check (host = auth.uid() or is_admin());
drop policy if exists "delete own" on events;
create policy "delete own" on events for delete to authenticated using (host = auth.uid() or is_admin());

-- Only admins may flip "hidden"; hosts editing their own event keep whatever it was.
create or replace function guard_event_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hidden is distinct from old.hidden and not is_admin() and current_setting('psy.system', true) is distinct from 'on' then
    new.hidden := old.hidden;
  end if;
  new.going_count := old.going_count;
  if current_setting('psy.system', true) = 'on' then
    new.going_count := (select count(*) from event_going where event_id = new.id);
  end if;
  return new;
end $$;
drop trigger if exists events_guard on events;
create trigger events_guard before update on events for each row execute function guard_event_update();

-- Going: you can see who's going except people you blocked (or who blocked you). You can only add yourself.
drop policy if exists "read" on event_going;
create policy "read" on event_going for select to authenticated using (
  user_id = auth.uid() or (not blocked_between(auth.uid(), user_id)
  and exists (select 1 from events e where e.id = event_id and not blocked_between(auth.uid(), e.host) and not e.hidden)));
drop policy if exists "join" on event_going;
create policy "join" on event_going for insert to authenticated with check (
  user_id = auth.uid() and is_active() and not reminded
  and exists (select 1 from events e where e.id = event_id and not e.hidden and not blocked_between(auth.uid(), e.host)
              and coalesce(e.ends_at, e.starts_at + interval '3 hours') > now()));
drop policy if exists "change own" on event_going;
create policy "change own" on event_going for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "leave" on event_going;
create policy "leave" on event_going for delete to authenticated using (user_id = auth.uid());

-- Changing the reminder choice re-arms it.
create or replace function event_going_rearm() returns trigger language plpgsql as $$
begin
  if new.remind is distinct from old.remind then new.reminded := false; end if;
  return new;
end $$;
drop trigger if exists event_going_rearm on event_going;
create trigger event_going_rearm before update on event_going for each row execute function event_going_rearm();

-- Keep the going count on the event (it counts everyone, even people hidden from you).
create or replace function event_going_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare eid uuid := coalesce(new.event_id, old.event_id);
begin
  perform set_config('psy.system', 'on', true);
  update events set going_count = going_count where id = eid;
  perform set_config('psy.system', 'off', true);
  return null;
end $$;
drop trigger if exists event_going_count on event_going;
create trigger event_going_count after insert or delete on event_going for each row execute function event_going_count();

-- Reports: members see only their own; admins see all.
drop policy if exists "read" on event_reports;
create policy "read" on event_reports for select to authenticated using (reporter = auth.uid() or is_admin());
drop policy if exists "report" on event_reports;
create policy "report" on event_reports for insert to authenticated with check (
  reporter = auth.uid() and is_active() and status = 'open'
  and exists (select 1 from events e where e.id = event_id and e.host <> auth.uid()));
drop policy if exists "admin decide" on event_reports;
create policy "admin decide" on event_reports for update to authenticated using (is_admin()) with check (is_admin());

-- 3 open reports from different members who joined 7+ days ago hide the event and tell the host.
create or replace function apply_event_report_hide() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; e events;
begin
  select count(distinct r.reporter) into n from event_reports r join profiles p on p.id = r.reporter
   where r.event_id = new.event_id and r.status = 'open' and p.created_at <= now() - interval '7 days';
  select * into e from events where id = new.event_id;
  if n >= 3 and not e.hidden then
    perform set_config('psy.system', 'on', true);
    update events set hidden = true where id = new.event_id;
    perform set_config('psy.system', 'off', true);
    insert into notifications (user_id, kind, body, link)
      values (e.host, 'event', 'Your event "' || e.title || '" is hidden after several reports. An admin will review it.', '/events/' || e.id);
  end if;
  return new;
end $$;
drop trigger if exists event_reports_hide on event_reports;
create trigger event_reports_hide after insert on event_reports for each row execute function apply_event_report_hide();

-- When a host deletes an upcoming event, tell the people who said they were going.
create or replace function notify_event_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.starts_at > now() then
    insert into notifications (user_id, kind, body, link)
    select g.user_id, 'event', 'Cancelled: "' || old.title || '" was removed by its host.', '/events'
      from event_going g where g.event_id = old.id and g.user_id <> old.host;
  end if;
  return old;
end $$;
drop trigger if exists events_cancelled on events;
create trigger events_cancelled before delete on events for each row execute function notify_event_cancelled();

-- When a host moves the start time, tell the people going and re-arm their reminders.
create or replace function notify_event_moved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.starts_at is distinct from old.starts_at then
    update event_going set reminded = false where event_id = new.id;
    insert into notifications (user_id, kind, body, link)
    select g.user_id, 'event', 'Time changed: "' || new.title || '" has a new date or time.', '/events/' || new.id
      from event_going g where g.event_id = new.id and g.user_id <> new.host;
  end if;
  return new;
end $$;
drop trigger if exists events_moved on events;
create trigger events_moved after update on events for each row execute function notify_event_moved();

-- Reminders. There is no server clock job on the free plan, so the app calls this every few minutes
-- for whoever is online. It turns every due reminder (for anyone) into a notification, once; the
-- caller's app then sends the phone pushes for them.
create or replace function deliver_event_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then return 0; end if;
  with due as (
    update event_going g set reminded = true
      from events e
     where e.id = g.event_id and not g.reminded and g.remind <> 'none' and not e.hidden
       and e.starts_at > now()
       and e.starts_at - case g.remind when '1h' then interval '1 hour' else interval '1 day' end <= now()
    returning g.user_id, e.id, e.title, e.starts_at
  )
  insert into notifications (user_id, kind, body, link)
  select user_id, 'event',
         'Reminder: "' || title || '" starts in ' ||
           case when starts_at - now() <= interval '90 minutes'
                then greatest(1, round(extract(epoch from starts_at - now()) / 60))::int || ' min'
                else round(extract(epoch from starts_at - now()) / 3600)::int || ' hours' end || '.',
         '/events/' || id
    from due;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function deliver_event_reminders() to authenticated;

-- Event alerts, like other notifications, go out as phone pushes.
-- (claim_my_pushes already sends any notification the caller caused for someone else.)
