-- Fix pack 025: welcome checklist on Home for new members. Safe to run more than once. Also appended to schema.sql.
--   * profiles.first_room_at: when the member first joined (or hosted) a live room. Set automatically the first
--     time they enter any room, so "Join a room" stays ticked after they leave it.
--   * profiles.welcome_hidden_at: when the member closed the checklist, so it stays hidden on every device.
--   * Members who already hosted a room are ticked from their first room's start time.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists first_room_at timestamptz;
alter table profiles add column if not exists welcome_hidden_at timestamptz;

create or replace function mark_first_room() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update profiles set first_room_at = now() where id = new.user_id and first_room_at is null;
  return new;
end $$;
drop trigger if exists room_participants_first_room on room_participants;
create trigger room_participants_first_room after insert on room_participants for each row execute function mark_first_room();

update profiles p set first_room_at = r.first
  from (select host, min(created_at) as first from rooms group by host) r
 where r.host = p.id and p.first_room_at is null;
