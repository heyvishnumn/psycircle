-- Fix pack 012: keep people in a voice room while their app is minimised. Safe to run more than once. Also appended to schema.sql.
-- Phones slow down minimised apps, so check-ins can arrive only once a minute. Wait 5 minutes (was 2)
-- before treating someone as gone, and before ending a room that nobody is in.
create or replace function end_stale_rooms() returns void
language sql security definer set search_path = public as $$
  delete from room_participants where last_seen < now() - interval '5 minutes';
  update rooms r set live = false, ended_at = now()
   where r.live and r.created_at < now() - interval '3 minutes'
     and not exists (select 1 from room_participants p where p.room_id = r.id);
$$;
grant execute on function end_stale_rooms() to authenticated;
