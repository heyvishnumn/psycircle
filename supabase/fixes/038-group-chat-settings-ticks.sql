-- Fix pack 038: group chat settings, pinned messages and message ticks. Safe to run more than once.
-- Also appended to schema.sql. Run after 030 (word filter) if you use it; works without it too.
--
-- 1. Groups get an optional description (up to 500 characters) and a "members can see who's in the group"
--    switch (on by default). Only a group admin can rename the group, change the description or flip the
--    switch. With the switch off, members see only themselves and the admins; the messages still show
--    each sender's name. Circle chats are renamed from the circle page, as before.
-- 2. A group admin can remove a member. The removed person gets a notification and loses the chat.
--    If the last admin leaves, the longest-standing member becomes admin so a group is never left without one.
-- 3. Pinned messages: anyone in the chat can pin up to 3 messages. Pinning a 4th unpins the oldest pin.
-- 4. Message ticks: each member's "delivered up to" time is saved when their app is open (checked every
--    30 seconds and whenever a message arrives). Read time was already saved when they open the chat; it
--    now uses the server clock. chat_receipts() tells the sender the oldest delivered/read time among the
--    other members, so in a group a message is "read" only once everyone has read it.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- ---------- 1. Description and member list switch ----------
alter table conversations add column if not exists description text;
alter table conversations add column if not exists members_visible boolean not null default true;
alter table conversations drop constraint if exists conversations_description_check;
alter table conversations add constraint conversations_description_check check (description is null or char_length(description) <= 500);

alter table conversation_members add column if not exists joined_at timestamptz not null default now();

-- Delivered time. Existing rows start at their read time so old chats don't all jump to two ticks.
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'conversation_members' and column_name = 'last_delivered_at') then
    alter table conversation_members add column last_delivered_at timestamptz not null default now();
    update conversation_members set last_delivered_at = last_read_at;
  end if;
end $$;

create or replace function is_chat_admin(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = conv and user_id = auth.uid() and is_admin);
$$;
grant execute on function is_chat_admin(uuid) to authenticated;

create or replace function chat_members_visible(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not is_group or members_visible from conversations where id = conv), true);
$$;
grant execute on function chat_members_visible(uuid) to authenticated;

-- Member list: everyone in the chat sees it, unless an admin has hidden it. Then members see themselves
-- and the admins; admins still see everyone.
drop policy if exists "read" on conversation_members;
create policy "read" on conversation_members for select to authenticated using (
  is_member(conversation_id)
  and (user_id = auth.uid() or is_admin or chat_members_visible(conversation_id) or is_chat_admin(conversation_id))
);

-- Group info changes go through update_group() only.
revoke update on conversations from authenticated;
drop policy if exists "rename" on conversations;

create or replace function update_group(conv uuid, p_title text, p_description text, p_members_visible boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  select * into c from conversations where id = conv;
  if c.id is null or not c.is_group then raise exception 'Group not found'; end if;
  if not is_chat_admin(conv) then raise exception 'Only a group admin can change the group info'; end if;
  if to_regclass('public.circles') is not null
     and exists (select 1 from circles where conversation_id = conv)
     and btrim(coalesce(p_title, '')) is distinct from c.title then
    raise exception 'Rename this circle from the circle page';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 80 then
    raise exception 'Group name needs 1 to 80 characters';
  end if;
  update conversations
     set title = btrim(p_title),
         description = nullif(btrim(coalesce(p_description, '')), ''),
         members_visible = coalesce(p_members_visible, true)
   where id = conv;
end $$;
grant execute on function update_group(uuid, text, text, boolean) to authenticated;

-- Word filter (030) also checks the description.
do $$ begin
  if exists (select 1 from pg_proc where proname = 'moderation_check') then
    drop trigger if exists zz_word_filter on conversations;
    create trigger zz_word_filter before insert or update on conversations for each row
      execute function moderation_check('group', 'created_by', 'block_only', 'title', 'description');
  end if;
end $$;

-- ---------- 2. Remove a member; never leave a group without an admin ----------
create or replace function remove_group_member(conv uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  select * into c from conversations where id = conv;
  if c.id is null or not c.is_group then raise exception 'Group not found'; end if;
  if not is_chat_admin(conv) then raise exception 'Only a group admin can remove people'; end if;
  if uid = auth.uid() then raise exception 'Use Leave group to leave'; end if;
  if to_regclass('public.circles') is not null and exists (select 1 from circles where conversation_id = conv) then
    raise exception 'Manage circle members from the circle page';
  end if;
  delete from conversation_members where conversation_id = conv and user_id = uid;
  if not found then raise exception 'That person is not in this group'; end if;
  insert into notifications (user_id, kind, body, link)
    values (uid, 'message', 'You were removed from the group "' || coalesce(c.title, 'Group') || '"', '/messages');
end $$;
grant execute on function remove_group_member(uuid, uuid) to authenticated;

create or replace function keep_a_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_admin
     and exists (select 1 from conversations where id = old.conversation_id and is_group)
     and not exists (select 1 from conversation_members where conversation_id = old.conversation_id and is_admin) then
    update conversation_members set is_admin = true
     where (conversation_id, user_id) = (
       select conversation_id, user_id from conversation_members
        where conversation_id = old.conversation_id order by joined_at, user_id limit 1);
  end if;
  return null;
end $$;
drop trigger if exists conversation_members_keep_admin on conversation_members;
create trigger conversation_members_keep_admin after delete on conversation_members
  for each row execute function keep_a_group_admin();

-- ---------- 3. Pinned messages ----------
create table if not exists pinned_messages (
  message_id uuid primary key references messages on delete cascade,
  conversation_id uuid not null references conversations on delete cascade,
  pinned_by uuid references profiles on delete set null,
  pinned_at timestamptz not null default now()
);
create index if not exists pinned_messages_conv_idx on pinned_messages (conversation_id, pinned_at);
alter table pinned_messages enable row level security;
drop policy if exists "read" on pinned_messages;
create policy "read" on pinned_messages for select to authenticated using (is_member(conversation_id));
revoke insert, update, delete on pinned_messages from authenticated;
grant select on pinned_messages to authenticated;

create or replace function pin_message(msg uuid, pin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  select conversation_id into conv from messages where id = msg;
  if conv is null or not is_member(conv) then raise exception 'Message not found'; end if;
  if not can_send(conv) then raise exception 'You can only pin in chats you can write in'; end if;
  if pin then
    insert into pinned_messages (message_id, conversation_id, pinned_by) values (msg, conv, auth.uid())
      on conflict (message_id) do update set pinned_at = now(), pinned_by = auth.uid();
    delete from pinned_messages where message_id in (
      select message_id from pinned_messages where conversation_id = conv order by pinned_at desc offset 3);
  else
    delete from pinned_messages where message_id = msg;
  end if;
end $$;
grant execute on function pin_message(uuid, boolean) to authenticated;

-- ---------- 4. Delivered and read ticks ----------
-- Called by the app when it is open: everything up to now has reached this device.
create or replace function mark_chats_delivered() returns void
language sql security definer set search_path = public as $$
  update conversation_members set last_delivered_at = now()
   where user_id = auth.uid() and last_delivered_at < now();
$$;
grant execute on function mark_chats_delivered() to authenticated;

-- Called when you open a chat or a message arrives while it is open.
create or replace function mark_chat_read(conv uuid) returns void
language sql security definer set search_path = public as $$
  update conversation_members set last_read_at = now(), last_delivered_at = greatest(last_delivered_at, now())
   where conversation_id = conv and user_id = auth.uid();
$$;
grant execute on function mark_chat_read(uuid) to authenticated;

-- For the sender's ticks: the oldest delivered and read times among everyone else in the chat.
-- Works even when the member list is hidden (only times, no names).
create or replace function chat_receipts(conv uuid)
returns table (delivered_upto timestamptz, read_upto timestamptz, others int)
language sql stable security definer set search_path = public as $$
  select min(greatest(last_delivered_at, last_read_at)), min(last_read_at), count(*)::int
    from conversation_members
   where conversation_id = conv and user_id <> auth.uid() and is_member(conv);
$$;
grant execute on function chat_receipts(uuid) to authenticated;

-- The same for every chat you're in, for the ticks on the Messages list.
create or replace function my_chat_receipts()
returns table (conversation_id uuid, delivered_upto timestamptz, read_upto timestamptz, others int)
language sql stable security definer set search_path = public as $$
  select o.conversation_id, min(greatest(o.last_delivered_at, o.last_read_at)), min(o.last_read_at), count(*)::int
    from conversation_members mine
    join conversation_members o on o.conversation_id = mine.conversation_id and o.user_id <> mine.user_id
   where mine.user_id = auth.uid()
   group by o.conversation_id;
$$;
grant execute on function my_chat_receipts() to authenticated;
