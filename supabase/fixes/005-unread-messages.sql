-- Fix pack 005: unread message count for the Messages tab. Safe to run more than once. Also appended to schema.sql.
create or replace function unread_chats() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from conversation_members cm
   where cm.user_id = auth.uid()
     and exists (select 1 from messages m where m.conversation_id = cm.conversation_id
                  and m.sender <> auth.uid() and m.created_at > cm.last_read_at);
$$;
grant execute on function unread_chats() to authenticated;
