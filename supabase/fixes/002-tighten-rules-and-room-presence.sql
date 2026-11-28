-- Fix pack 002 (bug sweep). Safe to run more than once. Also appended to schema.sql for new setups.

-- 1. Only allow members to change the columns the app actually edits.
--    (Stops e.g. moving your chat membership into another chat, or turning a 1:1 chat into a "group" to dodge blocks.)
revoke update on conversation_members from authenticated;
grant update (last_read_at) on conversation_members to authenticated;
revoke update on conversations from authenticated;
grant update (title) on conversations to authenticated;
revoke update on room_participants from authenticated;
grant update (role, hand_raised) on room_participants to authenticated;
revoke update on rooms from authenticated;
grant update (title, live, ended_at) on rooms to authenticated;
revoke update on posts from authenticated;
grant update (body, topic) on posts to authenticated;
revoke update on referrals from authenticated;
grant update (status, response_note, responded_at) on referrals to authenticated;
revoke update on connections from authenticated;
grant update (status, responded_at) on connections to authenticated;
revoke update on invites from authenticated;

-- 2. Connections: new requests must start as "pending", only the person asked can accept/decline,
--    and only one connection row per pair of people.
drop policy if exists "request" on connections;
create policy "request" on connections for insert to authenticated with check (
  requester = auth.uid() and status = 'pending' and is_active()
  and not exists (select 1 from blocks b where (b.blocker = addressee and b.blocked = auth.uid()) or (b.blocker = auth.uid() and b.blocked = addressee)));
drop policy if exists "respond" on connections;
create policy "respond" on connections for update to authenticated using (addressee = auth.uid());
create unique index if not exists connections_pair_idx on connections (least(requester, addressee), greatest(requester, addressee));

-- 3. Referrals: only the recipient can accept/decline/complete.
drop policy if exists "respond" on referrals;
create policy "respond" on referrals for update to authenticated using (recipient = auth.uid());

-- 4. Appeals must start as pending.
drop policy if exists "create own" on appeals;
create policy "create own" on appeals for insert to authenticated with check (user_id = auth.uid() and status = 'pending');

-- 5. Reports stay anonymous: the reported member can no longer read who reported them,
--    only the reasons (through my_report_reasons()).
drop policy if exists "read" on reports;
create policy "read" on reports for select to authenticated using (reporter = auth.uid() or is_admin());
create or replace function my_report_reasons() returns table (reason text, description text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select reason, description, created_at from reports where reported = auth.uid() and status = 'open' order by created_at;
$$;
grant execute on function my_report_reasons() to authenticated;

-- 6. Admins can send notifications (hold/appeal messages from the Admin tab).
drop policy if exists "admin send" on notifications;
create policy "admin send" on notifications for insert to authenticated with check (is_admin());

-- 7. Profiles: members can't edit system fields (join date, username timer, sign-up method, LinkedIn id).
create or replace function check_username_change() returns trigger
language plpgsql as $$
begin
  if new.username is distinct from old.username then
    if new.username !~ '^[a-z0-9_.]{3,30}$' then
      raise exception 'Usernames use 3-30 lowercase letters, numbers, dots or underscores';
    end if;
    if old.username_changed_at is not null and old.username_changed_at > now() - interval '14 days' then
      raise exception 'You can change your username once every 14 days';
    end if;
    new.username_changed_at := now();
  else
    new.username_changed_at := old.username_changed_at;
  end if;
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    new.is_admin := old.is_admin;
    new.status := old.status;
    new.hold_reason := old.hold_reason;
    new.created_at := old.created_at;
    new.signup_method := old.signup_method;
    new.linkedin_id := old.linkedin_id;
  end if;
  return new;
end $$;

-- 8. Room presence: each open room page "checks in" every 30s, so counts are real
--    and rooms nobody is in end automatically.
alter table room_participants add column if not exists last_seen timestamptz not null default now();
grant update (role, hand_raised, last_seen) on room_participants to authenticated;
create or replace function end_stale_rooms() returns void
language sql security definer set search_path = public as $$
  delete from room_participants where last_seen < now() - interval '2 minutes';
  update rooms r set live = false, ended_at = now()
   where r.live and r.created_at < now() - interval '3 minutes'
     and not exists (select 1 from room_participants p where p.room_id = r.id);
$$;
grant execute on function end_stale_rooms() to authenticated;

-- 9. Make sure live updates (chat, notifications, rooms) are switched on. Each table separately,
--    so one already being on doesn't stop the others.
do $$ begin alter publication supabase_realtime add table messages; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table notifications; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table room_participants; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table rooms; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table conversation_members; exception when others then null; end $$;
