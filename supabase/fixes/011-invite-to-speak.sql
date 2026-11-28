-- Fix pack 011: "Invite up" in a public room now asks the listener first. They join the speakers only if they accept. Safe to run more than once. Also appended to schema.sql.
alter table room_participants add column if not exists invited_up boolean not null default false;
grant update (role, hand_raised, last_seen, invited_up) on room_participants to authenticated;

create or replace function guard_room_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare mod boolean := is_room_mod(old.room_id);
begin
  -- Only the host or a moderator can send an invitation to speak; the listener can decline it.
  if new.invited_up and not old.invited_up and not mod then raise exception 'Only the host or a moderator can invite someone to speak'; end if;
  if new.role is distinct from old.role then
    if old.user_id = auth.uid() and old.role = 'listener' and new.role = 'speaker' and old.invited_up then
      null; -- accepting an invitation to speak
    elsif old.user_id = auth.uid() and new.role = 'listener' and old.role in ('speaker','moderator') then
      null; -- stepping down from the stage
    elsif not mod then
      raise exception 'Only the host or a moderator can change roles';
    elsif new.role in ('host','moderator') and not exists (select 1 from rooms where id = old.room_id and host = auth.uid()) then
      raise exception 'Only the host can appoint moderators';
    end if;
    new.invited_up := false;
    new.hand_raised := false;
  end if;
  return new;
end $$;
