-- Fix pack 019: scheduled voice rooms with RSVPs and reminders. Safe to run more than once. Also appended to schema.sql.
-- A host plans a public or private room for later. Members tap "Going" or "Remind me".
-- 15 minutes before, everyone who RSVPed (and the host) gets an in-app + phone alert, and when the host
-- starts it they get "live now". Private plans are seen only by the host and the people invited.
-- Blocks work both ways: you never see plans from someone you blocked or who blocked you.
-- Notification kinds: 'room_plan' = news about a plan (no pop-up); 'room' = reminders and "live now" (pop-up).

-- ---------- Tables ----------
create table if not exists scheduled_rooms (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  about text check (about is null or char_length(about) <= 600),
  is_private boolean not null default false,
  starts_at timestamptz not null,
  duration_min int not null default 60 check (duration_min between 15 and 240),
  room_id uuid references rooms on delete set null,   -- set when the host starts it
  cancelled_at timestamptz,
  soon_sent boolean not null default false,           -- the "starts in 15 minutes" alert went out
  host_nudged boolean not null default false,         -- the host got "time to start"
  created_at timestamptz not null default now()
);
create index if not exists scheduled_rooms_starts_idx on scheduled_rooms (starts_at);

create table if not exists scheduled_room_invites (
  sroom_id uuid not null references scheduled_rooms on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  primary key (sroom_id, user_id)
);

create table if not exists scheduled_room_rsvps (
  sroom_id uuid not null references scheduled_rooms on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  going boolean not null default true,                -- true = "Going", false = just "Remind me"
  created_at timestamptz not null default now(),
  primary key (sroom_id, user_id)
);

-- Settings only the database can read (the reminder key and the app's web address).
create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('reminder_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psycircle.vercel.app') on conflict do nothing;

-- ---------- Who can see what ----------
create or replace function blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;

create or replace function can_see_sroom(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from scheduled_rooms s
     where s.id = sid
       and (s.host = auth.uid()
            or (not blocked_between(s.host, auth.uid())
                and (not s.is_private or exists (select 1 from scheduled_room_invites i where i.sroom_id = s.id and i.user_id = auth.uid())))));
$$;
create or replace function is_sroom_host(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from scheduled_rooms where id = sid and host = auth.uid());
$$;
grant execute on function blocked_between(uuid, uuid), can_see_sroom(uuid), is_sroom_host(uuid) to authenticated;

alter table scheduled_rooms enable row level security;
alter table scheduled_room_invites enable row level security;
alter table scheduled_room_rsvps enable row level security;

drop policy if exists "read" on scheduled_rooms;
create policy "read" on scheduled_rooms for select to authenticated using (can_see_sroom(id));
drop policy if exists "create" on scheduled_rooms;
create policy "create" on scheduled_rooms for insert to authenticated with check (
  host = auth.uid() and is_active() and cancelled_at is null and room_id is null
  and starts_at > now() - interval '5 minutes' and starts_at < now() + interval '120 days');
drop policy if exists "host edit" on scheduled_rooms;
create policy "host edit" on scheduled_rooms for update to authenticated using (host = auth.uid()) with check (host = auth.uid());
revoke update on scheduled_rooms from authenticated;
grant select, insert on scheduled_rooms to authenticated;
grant update (title, about, is_private, starts_at, duration_min, cancelled_at) on scheduled_rooms to authenticated;

drop policy if exists "read" on scheduled_room_invites;
create policy "read" on scheduled_room_invites for select to authenticated using (user_id = auth.uid() or is_sroom_host(sroom_id));
drop policy if exists "host invites" on scheduled_room_invites;
create policy "host invites" on scheduled_room_invites for insert to authenticated with check (
  is_sroom_host(sroom_id) and are_connected(auth.uid(), user_id));
drop policy if exists "host removes" on scheduled_room_invites;
create policy "host removes" on scheduled_room_invites for delete to authenticated using (is_sroom_host(sroom_id));
grant select, insert, delete on scheduled_room_invites to authenticated;

drop policy if exists "read" on scheduled_room_rsvps;
create policy "read" on scheduled_room_rsvps for select to authenticated using (
  user_id = auth.uid() or (can_see_sroom(sroom_id) and not blocked_between(user_id, auth.uid())));
drop policy if exists "rsvp" on scheduled_room_rsvps;
create policy "rsvp" on scheduled_room_rsvps for insert to authenticated with check (
  user_id = auth.uid() and is_active() and can_see_sroom(sroom_id)
  and exists (select 1 from scheduled_rooms s where s.id = sroom_id and s.cancelled_at is null and s.starts_at > now() - interval '3 hours'));
drop policy if exists "change own" on scheduled_room_rsvps;
create policy "change own" on scheduled_room_rsvps for update to authenticated using (user_id = auth.uid());
drop policy if exists "remove own" on scheduled_room_rsvps;
create policy "remove own" on scheduled_room_rsvps for delete to authenticated using (user_id = auth.uid() or is_sroom_host(sroom_id));
revoke update on scheduled_room_rsvps from authenticated;
grant select, insert, delete on scheduled_room_rsvps to authenticated;
grant update (going) on scheduled_room_rsvps to authenticated;

-- ---------- Alerts the host's own actions cause (sent by the host's app, like other alerts) ----------
create or replace function host_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(coalesce(salutation || ' ', '') || full_name), ''), 'A member') from profiles where id = uid;
$$;

-- New public plan: tell the host's connections. Private plans are announced per invite instead.
create or replace function notify_sroom_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_private then return new; end if;
  insert into notifications (user_id, kind, body, link)
  select case when c.requester = new.host then c.addressee else c.requester end,
         'room_plan', host_name(new.host) || ' scheduled a voice room: "' || new.title || '"', '/rooms/upcoming/' || new.id
    from connections c
   where c.status = 'accepted' and new.host in (c.requester, c.addressee)
     and not blocked_between(c.requester, c.addressee);
  return new;
end $$;
drop trigger if exists scheduled_rooms_notify_create on scheduled_rooms;
create trigger scheduled_rooms_notify_create after insert on scheduled_rooms for each row execute function notify_sroom_created();

create or replace function notify_sroom_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare s scheduled_rooms;
begin
  select * into s from scheduled_rooms where id = new.sroom_id;
  if s.cancelled_at is null and s.room_id is null then
    insert into notifications (user_id, kind, body, link)
    values (new.user_id, 'room_plan', host_name(s.host) || ' invited you to a private voice room: "' || s.title || '"', '/rooms/upcoming/' || s.id);
  end if;
  return new;
end $$;
drop trigger if exists scheduled_room_invites_notify on scheduled_room_invites;
create trigger scheduled_room_invites_notify after insert on scheduled_room_invites for each row execute function notify_sroom_invite();

-- A new time re-arms the reminders; once started, the plan can't be edited.
create or replace function guard_sroom_edit() returns trigger
language plpgsql as $$
begin
  if old.room_id is not null or old.cancelled_at is not null then
    raise exception 'This room has already started or was cancelled';
  end if;
  if new.starts_at is distinct from old.starts_at then
    if new.starts_at < now() - interval '5 minutes' then raise exception 'Pick a time in the future'; end if;
    new.soon_sent := false; new.host_nudged := false;
  end if;
  return new;
end $$;
drop trigger if exists scheduled_rooms_guard on scheduled_rooms;
create trigger scheduled_rooms_guard before update on scheduled_rooms for each row
  when (current_setting('psy.system', true) is distinct from 'on') execute function guard_sroom_edit();

create or replace function notify_sroom_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare msg text;
begin
  if new.cancelled_at is not null and old.cancelled_at is null then
    msg := host_name(new.host) || ' cancelled the voice room "' || new.title || '"';
  elsif new.starts_at is distinct from old.starts_at and new.cancelled_at is null then
    msg := host_name(new.host) || ' changed the time of "' || new.title || '". Tap to see the new time';
  else
    return new;
  end if;
  insert into notifications (user_id, kind, body, link)
  select r.user_id, 'room_plan', msg, '/rooms/upcoming/' || new.id
    from scheduled_room_rsvps r
   where r.sroom_id = new.id and r.user_id <> new.host and not blocked_between(r.user_id, new.host);
  return new;
end $$;
drop trigger if exists scheduled_rooms_notify_change on scheduled_rooms;
create trigger scheduled_rooms_notify_change after update on scheduled_rooms for each row execute function notify_sroom_change();

-- The host starts the planned room: it becomes a normal live room, invitees are let in, and RSVPs hear it's live.
create or replace function start_scheduled_room(sid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s scheduled_rooms; rid uuid;
begin
  select * into s from scheduled_rooms where id = sid for update;
  if s.id is null or s.host <> auth.uid() then raise exception 'Only the host can start this room'; end if;
  if not is_active() then raise exception 'Your account is on hold'; end if;
  if s.cancelled_at is not null then raise exception 'This room was cancelled'; end if;
  if s.room_id is not null then
    if exists (select 1 from rooms where id = s.room_id and live) then return s.room_id; end if;
    raise exception 'This room has already ended';
  end if;

  insert into rooms (host, title, is_private, live) values (s.host, s.title, s.is_private, true) returning id into rid;
  insert into room_participants (room_id, user_id, role) values (rid, s.host, 'host');
  if s.is_private then
    insert into room_invites (room_id, user_id)
    select rid, u from (select user_id u from scheduled_room_invites where sroom_id = sid
                        union select user_id from scheduled_room_rsvps where sroom_id = sid) x
     where u <> s.host and not blocked_between(u, s.host)
    on conflict do nothing;
  end if;
  perform set_config('psy.system', 'on', true);
  update scheduled_rooms set room_id = rid where id = sid;
  perform set_config('psy.system', 'off', true);

  -- Everyone who RSVPed and wasn't already told by the room's own alerts.
  insert into notifications (user_id, kind, body, link)
  select r.user_id, 'room', '"' || s.title || '" is live now. Tap to join', '/rooms/' || rid
    from scheduled_room_rsvps r
   where r.sroom_id = sid and r.user_id <> s.host and not blocked_between(r.user_id, s.host)
     and not exists (select 1 from notifications n where n.user_id = r.user_id and n.link = '/rooms/' || rid);
  return rid;
end $$;
grant execute on function start_scheduled_room(uuid) to authenticated;

-- ---------- Timed reminders (run every minute by the database; the app also nudges it) ----------
create or replace function room_reminder_tick() returns int
language plpgsql security definer set search_path = public as $$
declare made int := 0; n int; cfg_url text; cfg_key text;
begin
  -- 15 minutes before: everyone who RSVPed, plus the host.
  with due as (
    update scheduled_rooms s set soon_sent = true
     where not s.soon_sent and s.cancelled_at is null and s.room_id is null
       and s.starts_at > now() and s.starts_at <= now() + interval '15 minutes'
    returning s.*
  ), people as (
    select d.id, d.title, d.starts_at, r.user_id, false as is_host from due d join scheduled_room_rsvps r on r.sroom_id = d.id
     where r.user_id <> d.host and not blocked_between(r.user_id, d.host)
    union all
    select d.id, d.title, d.starts_at, d.host, true from due d
  )
  insert into notifications (user_id, kind, body, link, actor)
  select user_id, 'room',
         case when is_host then 'Your voice room "' || title || '" starts in ' || greatest(1, ceil(extract(epoch from starts_at - now()) / 60))::int || ' min. Open it to start when ready'
              else '"' || title || '" starts in ' || greatest(1, ceil(extract(epoch from starts_at - now()) / 60))::int || ' min' end,
         '/rooms/upcoming/' || id, null
    from people;
  get diagnostics n = row_count; made := made + n;

  -- Start time reached and the host hasn't started: nudge the host once.
  with due as (
    update scheduled_rooms s set host_nudged = true
     where not s.host_nudged and s.cancelled_at is null and s.room_id is null
       and s.starts_at <= now() and s.starts_at > now() - interval '1 hour'
    returning s.*
  )
  insert into notifications (user_id, kind, body, link, actor)
  select d.host, 'room', 'It''s time to start "' || d.title || '". '
         || case (select count(*) from scheduled_room_rsvps r where r.sroom_id = d.id)
              when 0 then 'Open it to go live'
              when 1 then '1 person is waiting'
              else (select count(*) from scheduled_room_rsvps r where r.sroom_id = d.id) || ' people are waiting' end,
         '/rooms/upcoming/' || d.id, null
    from due d;
  get diagnostics n = row_count; made := made + n;

  -- Ask the app to send these as phone alerts too (needs the pg_net extension).
  if made > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select value into cfg_url from app_private where name = 'app_url';
    select value into cfg_key from app_private where name = 'reminder_key';
    begin
      perform net.http_post(url := rtrim(cfg_url, '/') || '/api/room-reminders',
                            body := jsonb_build_object('key', cfg_key),
                            headers := '{"Content-Type": "application/json"}'::jsonb);
    exception when others then null;
    end;
  end if;
  return made;
end $$;
grant execute on function room_reminder_tick() to authenticated;

-- The app's server calls this (with the secret key) to collect reminder alerts to push, once each.
create or replace function claim_reminder_pushes(k text) returns table (endpoint text, p256dh text, auth text, title text, body text, link text)
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> coalesce((select value from app_private where name = 'reminder_key'), '') then return; end if;
  return query
  with mine as (
    update notifications n set pushed = true
     where n.actor is null and n.kind = 'room' and not n.pushed and n.created_at > now() - interval '15 minutes'
       and n.link like '/rooms/upcoming/%'
    returning n.user_id, n.body, n.link
  )
  select s.endpoint, s.p256dh, s.auth, 'PsyHuddle'::text, mine.body, mine.link
    from mine join push_subscriptions s on s.user_id = mine.user_id;
end $$;
revoke execute on function claim_reminder_pushes(text) from public;
grant execute on function claim_reminder_pushes(text) to anon, authenticated;

-- Live updates for the upcoming list.
do $$ begin alter publication supabase_realtime add table scheduled_rooms; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table scheduled_room_rsvps; exception when others then null; end $$;

-- Run the reminders every minute. Both extensions are free on Supabase. If either can't be switched on,
-- in-app reminders still appear whenever someone opens the app; only the phone alerts need these.
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-room-reminders', '* * * * *', 'select public.room_reminder_tick()');
exception when others then raise notice 'Reminder schedule not set: %', sqlerrm; end $$;

-- If the site moves (for example to psyhuddle.vercel.app), point the reminders at it:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';
