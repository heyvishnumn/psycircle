-- Fix: "infinite recursion detected in policy for relation rooms" (rooms <-> room_invites rules referenced each other).
-- Safe to run more than once. Already included in schema.sql for new setups.
create or replace function is_room_host(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms where id = rid and host = auth.uid());
$$;
create or replace function can_see_room(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms r where r.id = rid and (not r.is_private or r.host = auth.uid()))
      or exists (select 1 from room_invites where room_id = rid and user_id = auth.uid())
      or exists (select 1 from room_participants where room_id = rid and user_id = auth.uid());
$$;
grant execute on function is_room_host(uuid), can_see_room(uuid) to authenticated;

drop policy if exists "read" on rooms;
create policy "read" on rooms for select to authenticated using (not is_private or host = auth.uid() or can_see_room(id));
drop policy if exists "read" on room_invites;
create policy "read" on room_invites for select to authenticated using (user_id = auth.uid() or is_room_host(room_id));
drop policy if exists "host invites" on room_invites;
create policy "host invites" on room_invites for insert to authenticated with check (is_room_host(room_id));
drop policy if exists "leave" on room_participants;
create policy "leave" on room_participants for delete to authenticated using (user_id = auth.uid() or is_room_host(room_id));
