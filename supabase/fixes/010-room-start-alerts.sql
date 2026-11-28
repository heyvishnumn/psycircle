-- Fix pack 010: when someone starts a public voice room, tell their connections (in-app and push). Safe to run more than once. Also appended to schema.sql.
create or replace function notify_room_started() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if new.is_private or not new.live then return new; end if;
  select trim(coalesce(salutation || ' ', '') || full_name) into nm from profiles where id = new.host;
  nm := coalesce(nullif(nm, ''), 'A connection');
  insert into notifications (user_id, kind, body, link)
  select case when c.requester = new.host then c.addressee else c.requester end,
         'room', nm || ' started a live voice room: "' || new.title || '"', '/rooms/' || new.id
    from connections c
   where c.status = 'accepted' and new.host in (c.requester, c.addressee)
     and not exists (select 1 from blocks b where (b.blocker = c.requester and b.blocked = c.addressee) or (b.blocker = c.addressee and b.blocked = c.requester));
  return new;
end $$;
drop trigger if exists rooms_notify_start on rooms;
create trigger rooms_notify_start after insert on rooms for each row execute function notify_room_started();
