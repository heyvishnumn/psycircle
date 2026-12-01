-- Fix pack 035: peer supervision circles. Safe to run more than once. Also appended to schema.sql.
-- Run after 019 (scheduled rooms). 030 (word filter) is optional: if it's installed, circle names are checked too.
--
-- A circle is a small private group (up to 8 people) that meets in a voice room on a repeating slot,
-- for example every other Thursday at 8 PM, to talk through difficult cases.
--   * Invite only. Circles never appear in the feed, search or the public room list.
--   * The lead invites their connections. An invite has to be accepted, and joining means agreeing
--     to share no client names or identifying details.
--   * Every circle has its own group chat (a normal group in Messages) for notes between meetings.
--   * The next meeting is always planned as a private scheduled room (fix 019), so members get the
--     15-minute reminder and "live now" alert. Any member can start the room, not only the lead.
--   * When a meeting has started, been skipped, or is more than an hour overdue, the next one is planned.
--   * If the lead leaves, the member who joined first takes over. When the last member leaves, the circle ends.
-- Notification kind: 'circle' (invites, joins, schedule changes).

-- ---------- Tables ----------
create table if not exists circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 80),
  about text check (about is null or char_length(about) <= 600),
  style text not null default 'peer' check (style in ('peer', 'guided')),   -- guided = a senior psychologist leads
  lead uuid references profiles on delete set null,
  created_by uuid references profiles on delete set null,
  every_days int not null default 14 check (every_days in (7, 14, 28)),
  first_at timestamptz not null,                     -- the first meeting; later ones repeat from it
  tz text not null default 'Asia/Kolkata',           -- the lead's time zone, so 8 PM stays 8 PM
  duration_min int not null default 60 check (duration_min between 30 and 120),
  conversation_id uuid references conversations on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists circle_members (
  circle_id uuid not null references circles on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  agreed_at timestamptz not null default now(),      -- agreed to share no client identifiers
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists circle_members_user_idx on circle_members (user_id);

create table if not exists circle_invites (
  circle_id uuid not null references circles on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  invited_by uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists circle_invites_user_idx on circle_invites (user_id);

alter table scheduled_rooms add column if not exists circle_id uuid references circles on delete cascade;
create index if not exists scheduled_rooms_circle_idx on scheduled_rooms (circle_id, starts_at);
alter table rooms add column if not exists circle_id uuid references circles on delete set null;

-- ---------- Helpers ----------
create or replace function is_circle_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_members where circle_id = cid and user_id = auth.uid());
$$;
create or replace function is_circle_lead(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circles where id = cid and lead = auth.uid() and archived_at is null);
$$;
create or replace function circle_invited(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_invites where circle_id = cid and user_id = auth.uid());
$$;
-- Members plus open invites. A circle holds 8 people at most.
create or replace function circle_seats_taken(cid uuid) returns int
language sql stable security definer set search_path = public as $$
  select ((select count(*) from circle_members where circle_id = cid) + (select count(*) from circle_invites where circle_id = cid))::int;
$$;
create or replace function circle_has_member(cid uuid, uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_members where circle_id = cid and user_id = uid);
$$;
grant execute on function is_circle_member(uuid), is_circle_lead(uuid), circle_invited(uuid), circle_seats_taken(uuid), circle_has_member(uuid, uuid) to authenticated;

-- ---------- Who can see what ----------
alter table circles enable row level security;
alter table circle_members enable row level security;
alter table circle_invites enable row level security;

drop policy if exists "read" on circles;
create policy "read" on circles for select to authenticated using (is_circle_member(id) or circle_invited(id));
revoke insert, update, delete on circles from authenticated;
grant select on circles to authenticated;

drop policy if exists "read" on circle_members;
create policy "read" on circle_members for select to authenticated using (is_circle_member(circle_id) or circle_invited(circle_id));
revoke insert, update, delete on circle_members from authenticated;
grant select on circle_members to authenticated;

drop policy if exists "read" on circle_invites;
create policy "read" on circle_invites for select to authenticated using (user_id = auth.uid() or is_circle_member(circle_id));
drop policy if exists "lead invites" on circle_invites;
create policy "lead invites" on circle_invites for insert to authenticated with check (
  invited_by = auth.uid() and is_active() and is_circle_lead(circle_id)
  and user_id <> auth.uid() and are_connected(auth.uid(), user_id) and not blocked_between(auth.uid(), user_id)
  and not circle_has_member(circle_id, user_id) and circle_seats_taken(circle_id) < 8);
drop policy if exists "decline or withdraw" on circle_invites;
create policy "decline or withdraw" on circle_invites for delete to authenticated using (user_id = auth.uid() or is_circle_lead(circle_id));
revoke update on circle_invites from authenticated;
grant select, insert, delete on circle_invites to authenticated;

-- Circle meetings are private scheduled rooms; members see them without a per-meeting invite.
create or replace function can_see_sroom(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from scheduled_rooms s
     where s.id = sid
       and (s.host = auth.uid()
            or (s.circle_id is not null and is_circle_member(s.circle_id))
            or (not blocked_between(s.host, auth.uid())
                and (not s.is_private or exists (select 1 from scheduled_room_invites i where i.sroom_id = s.id and i.user_id = auth.uid())))));
$$;

-- ---------- Alerts ----------
create or replace function notify_circle_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  select * into c from circles where id = new.circle_id;
  insert into notifications (user_id, kind, body, link)
  values (new.user_id, 'circle', host_name(new.invited_by) || ' invited you to the supervision circle "' || c.name || '"', '/circles/' || c.id);
  return new;
end $$;
drop trigger if exists circle_invites_notify on circle_invites;
create trigger circle_invites_notify after insert on circle_invites for each row execute function notify_circle_invite();

-- ---------- Scheduling ----------
-- The first meeting time at or after `after`, repeating every N days in the circle's own time zone.
create or replace function circle_next_slot(c circles, after timestamptz) returns timestamptz
language plpgsql stable as $$
declare la timestamp; lb timestamp; k int; nx timestamptz;
begin
  if after <= c.first_at then return c.first_at; end if;
  la := c.first_at at time zone c.tz;
  lb := after at time zone c.tz;
  k := ceil(extract(epoch from (lb - la)) / (c.every_days * 86400.0))::int;
  nx := (la + make_interval(days => k * c.every_days)) at time zone c.tz;
  if nx < after then nx := (la + make_interval(days => (k + 1) * c.every_days)) at time zone c.tz; end if;
  return nx;
end $$;

-- Makes sure the circle's next meeting is planned, and returns it. Members (and the database timer) call it.
create or replace function circle_ensure_next(cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c circles; sid uuid; last_at timestamptz; nx timestamptz;
begin
  if auth.uid() is not null and not is_circle_member(cid) then return null; end if;
  select * into c from circles where id = cid for update;
  if c.id is null or c.archived_at is not null then return null; end if;

  -- The lead's account is gone: the member who joined first takes over. Nobody left: the circle ends.
  if c.lead is null or not exists (select 1 from circle_members where circle_id = cid and user_id = c.lead) then
    select user_id into c.lead from circle_members where circle_id = cid order by joined_at limit 1;
    if c.lead is null then
      update circles set archived_at = now() where id = cid;
      return null;
    end if;
    update circles set lead = c.lead where id = cid;
  end if;

  select id into sid from scheduled_rooms
   where circle_id = cid and cancelled_at is null and room_id is null and starts_at > now() - interval '1 hour'
   order by starts_at limit 1;
  if sid is not null then return sid; end if;

  select max(starts_at) into last_at from scheduled_rooms where circle_id = cid;
  nx := circle_next_slot(c, greatest(now(), coalesce(last_at + interval '1 minute', now())));
  insert into scheduled_rooms (host, title, about, is_private, starts_at, duration_min, circle_id)
  values (c.lead, c.name, 'Supervision circle meeting. Please share no client names or identifying details.', true, nx, c.duration_min, cid)
  returning id into sid;
  -- Every member is "Going" by default, so they get the reminders. They can untick it for one meeting.
  insert into scheduled_room_rsvps (sroom_id, user_id, going)
  select sid, user_id, true from circle_members where circle_id = cid and user_id <> c.lead
  on conflict do nothing;
  return sid;
end $$;
grant execute on function circle_ensure_next(uuid) to authenticated;

-- The database timer runs this every 10 minutes.
create or replace function circle_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from circles where archived_at is null loop
    perform circle_ensure_next(r.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function circle_tick() from public, anon, authenticated;

-- Hand over the lead (and the host of the planned meeting) to the member who joined first.
create or replace function circle_hand_over(cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare nl uuid; c circles;
begin
  select * into c from circles where id = cid;
  select user_id into nl from circle_members where circle_id = cid order by joined_at limit 1;
  if nl is null then
    update circles set archived_at = now() where id = cid;
    update scheduled_rooms set cancelled_at = now() where circle_id = cid and room_id is null and cancelled_at is null;
    return null;
  end if;
  update circles set lead = nl where id = cid;
  perform set_config('psy.system', 'on', true);
  update scheduled_rooms set host = nl where circle_id = cid and room_id is null and cancelled_at is null;
  perform set_config('psy.system', 'off', true);
  delete from scheduled_room_rsvps r using scheduled_rooms s
   where r.sroom_id = s.id and s.circle_id = cid and s.room_id is null and r.user_id = nl;
  insert into notifications (user_id, kind, body, link)
  values (nl, 'circle', 'You now lead the supervision circle "' || c.name || '"', '/circles/' || cid);
  return nl;
end $$;
revoke execute on function circle_hand_over(uuid) from public, anon, authenticated;

-- ---------- Actions (all go through these, so the rules live in one place) ----------
create or replace function create_circle(p_name text, p_about text, p_style text, p_every_days int, p_first_at timestamptz,
                                         p_duration_min int, p_tz text, p_agree boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); conv uuid; cid uuid;
begin
  if me is null or not is_active() then raise exception 'Your account can''t create circles right now'; end if;
  if not coalesce(p_agree, false) then raise exception 'Please agree to share no client names or identifying details'; end if;
  if (select count(*) from circles where lead = me and archived_at is null) >= 5 then
    raise exception 'You can lead up to 5 circles at a time';
  end if;
  if p_first_at is null or p_first_at < now() - interval '5 minutes' then raise exception 'Pick a first meeting time in the future'; end if;
  if p_first_at > now() + interval '120 days' then raise exception 'Pick a first meeting within the next 4 months'; end if;
  begin perform now() at time zone coalesce(p_tz, 'Asia/Kolkata');
  exception when others then p_tz := 'Asia/Kolkata'; end;

  insert into conversations (is_group, title, created_by) values (true, btrim(p_name), me) returning id into conv;
  insert into conversation_members (conversation_id, user_id, is_admin) values (conv, me, true);
  insert into circles (name, about, style, lead, created_by, every_days, first_at, tz, duration_min, conversation_id)
  values (btrim(p_name), nullif(btrim(coalesce(p_about, '')), ''), coalesce(p_style, 'peer'), me, me, p_every_days, p_first_at,
          coalesce(p_tz, 'Asia/Kolkata'), p_duration_min, conv)
  returning id into cid;
  insert into circle_members (circle_id, user_id) values (cid, me);
  perform circle_ensure_next(cid);
  return cid;
end $$;
grant execute on function create_circle(text, text, text, int, timestamptz, int, text, boolean) to authenticated;

-- The lead edits the circle. A new day, time, length or name re-plans the next meeting.
create or replace function update_circle(cid uuid, p_name text, p_about text, p_style text, p_every_days int, p_first_at timestamptz,
                                         p_duration_min int, p_tz text) returns void
language plpgsql security definer set search_path = public as $$
declare c circles; replan boolean;
begin
  if not is_circle_lead(cid) then raise exception 'Only the circle''s lead can change it'; end if;
  select * into c from circles where id = cid for update;
  if p_first_at is distinct from c.first_at and p_first_at < now() - interval '5 minutes' then
    raise exception 'Pick a next meeting time in the future';
  end if;
  begin perform now() at time zone coalesce(p_tz, c.tz);
  exception when others then p_tz := c.tz; end;
  replan := p_first_at is distinct from c.first_at or p_every_days is distinct from c.every_days
         or p_duration_min is distinct from c.duration_min or btrim(p_name) is distinct from c.name;
  update circles set name = btrim(p_name), about = nullif(btrim(coalesce(p_about, '')), ''), style = coalesce(p_style, c.style),
         every_days = p_every_days, first_at = p_first_at, duration_min = p_duration_min, tz = coalesce(p_tz, c.tz)
   where id = cid;
  if c.conversation_id is not null and btrim(p_name) is distinct from c.name then
    update conversations set title = btrim(p_name) where id = c.conversation_id;
  end if;
  if replan then
    delete from scheduled_rooms where circle_id = cid and room_id is null and cancelled_at is null and starts_at > now() - interval '1 hour';
    perform circle_ensure_next(cid);
    insert into notifications (user_id, kind, body, link)
    select m.user_id, 'circle', host_name(auth.uid()) || ' updated the meeting plan for "' || btrim(p_name) || '"', '/circles/' || cid
      from circle_members m where m.circle_id = cid and m.user_id <> auth.uid();
  end if;
end $$;
grant execute on function update_circle(uuid, text, text, text, int, timestamptz, int, text) to authenticated;

-- Accept an invite. Joining means agreeing to keep client details out of the circle.
create or replace function join_circle(cid uuid, p_agree boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c circles;
begin
  if me is null or not is_active() then raise exception 'Your account can''t join circles right now'; end if;
  if not coalesce(p_agree, false) then raise exception 'Please agree to share no client names or identifying details'; end if;
  select * into c from circles where id = cid for update;
  if c.id is null or not exists (select 1 from circle_invites where circle_id = cid and user_id = me) then
    if circle_has_member(cid, me) then return; end if;
    raise exception 'This invite is no longer open';
  end if;
  if c.archived_at is not null then raise exception 'This circle has ended'; end if;
  if (select count(*) from circle_members where circle_id = cid) >= 8 then raise exception 'This circle is full (8 members)'; end if;
  if exists (select 1 from circle_members m where m.circle_id = cid and blocked_between(m.user_id, me)) then
    raise exception 'You can''t join this circle because of a block between you and a member';
  end if;

  delete from circle_invites where circle_id = cid and user_id = me;
  insert into circle_members (circle_id, user_id) values (cid, me) on conflict do nothing;
  if c.conversation_id is not null then
    insert into conversation_members (conversation_id, user_id) values (c.conversation_id, me) on conflict do nothing;
  end if;
  insert into scheduled_room_rsvps (sroom_id, user_id, going)
  select s.id, me, true from scheduled_rooms s
   where s.circle_id = cid and s.room_id is null and s.cancelled_at is null and s.starts_at > now() - interval '1 hour' and s.host <> me
  on conflict do nothing;
  insert into notifications (user_id, kind, body, link)
  select m.user_id, 'circle', host_name(me) || ' joined your circle "' || c.name || '"', '/circles/' || cid
    from circle_members m where m.circle_id = cid and m.user_id <> me;
  perform circle_ensure_next(cid);
end $$;
grant execute on function join_circle(uuid, boolean) to authenticated;

-- Shared by leaving and being removed: out of the member list, the group chat and future meetings.
create or replace function circle_drop_member(cid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  select * into c from circles where id = cid;
  delete from circle_members where circle_id = cid and user_id = uid;
  if c.conversation_id is not null then
    delete from conversation_members where conversation_id = c.conversation_id and user_id = uid;
  end if;
  delete from scheduled_room_rsvps r using scheduled_rooms s
   where r.sroom_id = s.id and s.circle_id = cid and s.room_id is null and r.user_id = uid;
  if c.lead = uid then perform circle_hand_over(cid); end if;
end $$;
revoke execute on function circle_drop_member(uuid, uuid) from public, anon, authenticated;

create or replace function leave_circle(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_circle_member(cid) then raise exception 'You''re not in this circle'; end if;
  perform 1 from circles where id = cid for update;
  perform circle_drop_member(cid, auth.uid());
end $$;
grant execute on function leave_circle(uuid) to authenticated;

create or replace function remove_circle_member(cid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  if not is_circle_lead(cid) then raise exception 'Only the circle''s lead can remove members'; end if;
  if uid = auth.uid() then raise exception 'To step away from your own circle, use Leave circle'; end if;
  select * into c from circles where id = cid for update;
  if not circle_has_member(cid, uid) then return; end if;
  perform circle_drop_member(cid, uid);
  insert into notifications (user_id, kind, body, link)
  values (uid, 'circle', 'You are no longer in the supervision circle "' || c.name || '"', '/circles');
end $$;
grant execute on function remove_circle_member(uuid, uuid) to authenticated;

-- The lead closes the circle. The group chat stays so members keep their notes.
create or replace function end_circle(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  if not is_circle_lead(cid) then raise exception 'Only the circle''s lead can end it'; end if;
  select * into c from circles where id = cid for update;
  update circles set archived_at = now() where id = cid;
  update scheduled_rooms set cancelled_at = now() where circle_id = cid and room_id is null and cancelled_at is null;
  delete from circle_invites where circle_id = cid;
  insert into notifications (user_id, kind, body, link)
  select m.user_id, 'circle', host_name(auth.uid()) || ' closed the supervision circle "' || c.name || '"', '/circles/' || cid
    from circle_members m where m.circle_id = cid and m.user_id <> auth.uid();
end $$;
grant execute on function end_circle(uuid) to authenticated;

-- ---------- Starting a planned room (same as fix 019, plus: any circle member can start a circle meeting) ----------
create or replace function start_scheduled_room(sid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s scheduled_rooms; rid uuid; me uuid := auth.uid();
begin
  select * into s from scheduled_rooms where id = sid for update;
  if s.id is null or (s.host <> me and not (s.circle_id is not null and is_circle_member(s.circle_id))) then
    raise exception 'Only the host can start this room';
  end if;
  if not is_active() then raise exception 'Your account is on hold'; end if;
  if s.cancelled_at is not null then raise exception 'This room was cancelled'; end if;
  if s.room_id is not null then
    if exists (select 1 from rooms where id = s.room_id and live) then return s.room_id; end if;
    raise exception 'This room has already ended';
  end if;

  insert into rooms (host, title, is_private, live, circle_id) values (me, s.title, s.is_private, true, s.circle_id) returning id into rid;
  insert into room_participants (room_id, user_id, role) values (rid, me, 'host');
  if s.is_private then
    insert into room_invites (room_id, user_id)
    select rid, u from (select user_id u from scheduled_room_invites where sroom_id = sid
                        union select user_id from scheduled_room_rsvps where sroom_id = sid
                        union select s.host
                        union select user_id from circle_members where s.circle_id is not null and circle_id = s.circle_id) x
     where u <> me and not blocked_between(u, me)
    on conflict do nothing;
  end if;
  perform set_config('psy.system', 'on', true);
  update scheduled_rooms set room_id = rid where id = sid;
  perform set_config('psy.system', 'off', true);

  insert into notifications (user_id, kind, body, link)
  select r.user_id, 'room', '"' || s.title || '" is live now. Tap to join', '/rooms/' || rid
    from scheduled_room_rsvps r
   where r.sroom_id = sid and r.user_id <> me and not blocked_between(r.user_id, me)
     and not exists (select 1 from notifications n where n.user_id = r.user_id and n.link = '/rooms/' || rid);
  -- A circle's next meeting is planned as soon as this one starts.
  if s.circle_id is not null then perform circle_ensure_next(s.circle_id); end if;
  return rid;
end $$;
grant execute on function start_scheduled_room(uuid) to authenticated;

-- ---------- Word filter (only if fix 030 is installed) ----------
do $$ begin
  if exists (select 1 from pg_proc where proname = 'moderation_check') then
    drop trigger if exists zz_word_filter on circles;
    create trigger zz_word_filter before insert or update on circles for each row
      execute function moderation_check('circle', 'lead', 'block_only', 'name', 'about');
  end if;
end $$;

-- ---------- Download my data: add circles ----------
create or replace function export_my_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d jsonb; extra jsonb;
begin
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'phone', (select to_jsonb(ph) from profile_phones ph where user_id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'topics_followed', (select coalesce(jsonb_agg(x), '[]') from topic_follows x where user_id = auth.uid()),
    'marked_helpful', (select coalesce(jsonb_agg(x), '[]') from post_helpful x where user_id = auth.uid()),
    'saved_posts', (select coalesce(jsonb_agg(x), '[]') from saved_posts x where user_id = auth.uid()),
    'job_posts', (select coalesce(jsonb_agg(x), '[]') from job_posts x where poster = auth.uid()),
    'job_reports_made', (select coalesce(jsonb_agg(x), '[]') from job_reports x where reporter = auth.uid()),
    'circles', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'about', c.about, 'lead', c.lead = auth.uid(),
                  'joined_at', m.joined_at, 'agreed_at', m.agreed_at, 'ended_at', c.archived_at)), '[]')
                  from circle_members m join circles c on c.id = m.circle_id where m.user_id = auth.uid()),
    'exported_at', now()
  ) into d;
  if to_regclass('public.mentor_offers') is not null then
    execute $q$ select jsonb_build_object(
      'mentor_offer', (select to_jsonb(o) from mentor_offers o where user_id = auth.uid()),
      'mentor_requests', (select coalesce(jsonb_agg(r), '[]') from mentor_requests r where auth.uid() in (mentee, mentor)),
      'research_posts', (select coalesce(jsonb_agg(r), '[]') from research_posts r where author = auth.uid())) $q$ into extra;
    d := d || extra;
  end if;
  return d;
end $$;

-- ---------- Live updates and the timer ----------
do $$ begin alter publication supabase_realtime add table circles; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table circle_members; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table circle_invites; exception when others then null; end $$;

do $$ begin
  perform cron.schedule('psyhuddle-circle-meetings', '*/10 * * * *', 'select public.circle_tick()');
exception when others then raise notice 'Circle schedule not set (the app still plans meetings when members open it): %', sqlerrm; end $$;
