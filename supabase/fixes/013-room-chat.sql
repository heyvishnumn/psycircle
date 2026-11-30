-- Fix pack 013: text chat inside voice rooms. Safe to run more than once. Also appended to schema.sql.
-- Only people who are in the room right now can read or send. Members who blocked each other don't see each
-- other's messages. Rooms are not recorded, so the chat is wiped as soon as the room ends.
create table if not exists room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms on delete cascade,
  sender uuid not null references profiles on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists room_messages_room_idx on room_messages (room_id, created_at);
alter table room_messages enable row level security;

create or replace function in_room(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_participants where room_id = rid and user_id = auth.uid());
$$;
-- Checks blocks in both directions (the blocks table itself only shows you the blocks you made).
create or replace function blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;
create or replace function room_is_live(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select live from rooms where id = rid), false);
$$;

drop policy if exists "read" on room_messages;
create policy "read" on room_messages for select to authenticated using (
  in_room(room_id) and not blocked_between(auth.uid(), sender));
drop policy if exists "send" on room_messages;
create policy "send" on room_messages for insert to authenticated with check (
  sender = auth.uid() and is_active() and in_room(room_id) and room_is_live(room_id));
-- You can delete your own message; the host, a moderator or an admin can remove anyone's.
drop policy if exists "delete" on room_messages;
create policy "delete" on room_messages for delete to authenticated using (
  sender = auth.uid() or is_room_mod(room_id) or is_admin());

revoke update on room_messages from authenticated;
grant select, insert, delete on room_messages to authenticated;
grant execute on function in_room(uuid), room_is_live(uuid), blocked_between(uuid, uuid) to authenticated;

create or replace function clear_room_chat() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.live and not new.live then delete from room_messages where room_id = new.id; end if;
  return new;
end $$;
drop trigger if exists rooms_clear_chat on rooms;
create trigger rooms_clear_chat after update on rooms for each row execute function clear_room_chat();

do $$ begin alter publication supabase_realtime add table room_messages; exception when others then null; end $$;
