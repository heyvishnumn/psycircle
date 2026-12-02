-- Fix pack 039: richer Messages screen. Run after 038. Safe to run more than once. Also appended to schema.sql.
--
-- 1. Pin chats to the top of your Messages list (only you see your pins). Up to 3 pinned chats;
--    pinning a 4th unpins the oldest.
-- 2. my_unread_counts(): how many unread messages each of your chats has, for the count badges.
-- Typing indicators need nothing here: they travel over the realtime channel and are never stored.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table conversation_members add column if not exists pinned_at timestamptz;

create or replace function pin_chat(conv uuid, pin boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(conv) then raise exception 'Chat not found'; end if;
  update conversation_members set pinned_at = case when pin then now() else null end
   where conversation_id = conv and user_id = auth.uid();
  if pin then
    update conversation_members set pinned_at = null
     where user_id = auth.uid() and conversation_id in (
       select conversation_id from conversation_members
        where user_id = auth.uid() and pinned_at is not null
        order by pinned_at desc offset 3);
  end if;
end $$;
grant execute on function pin_chat(uuid, boolean) to authenticated;

create or replace function my_unread_counts()
returns table (conversation_id uuid, unread int)
language sql stable security definer set search_path = public as $$
  select cm.conversation_id, count(m.id)::int
    from conversation_members cm
    join messages m on m.conversation_id = cm.conversation_id and m.sender <> auth.uid() and m.created_at > cm.last_read_at
   where cm.user_id = auth.uid()
   group by cm.conversation_id;
$$;
grant execute on function my_unread_counts() to authenticated;
