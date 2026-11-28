-- Fix pack 006: phone push notifications. Safe to run more than once. Also appended to schema.sql.
-- Each device that turns on alerts saves a subscription. After a member does something that should
-- alert others (sends a message, connects, refers, invites, comments), their app asks the server to
-- deliver the pushes for exactly those items, once.

create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id);
alter table push_subscriptions enable row level security;
drop policy if exists "own subs" on push_subscriptions;
create policy "own subs" on push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on push_subscriptions to authenticated;

-- Who caused each notification (triggers run as that member), and whether it has been pushed.
alter table notifications add column if not exists actor uuid default auth.uid();
alter table notifications add column if not exists pushed boolean not null default false;
alter table messages add column if not exists pushed boolean not null default false;
revoke update on messages from authenticated;

-- Returns the pushes this member's recent actions should trigger, and marks them as sent.
create or replace function claim_my_pushes() returns table (endpoint text, p256dh text, auth text, title text, body text, link text)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nm text;
begin
  if me is null then return; end if;
  select trim(coalesce(salutation || ' ', '') || full_name) into nm from profiles where id = me;

  return query
  with mine as (
    update messages m set pushed = true
     where m.sender = me and not m.pushed and m.created_at > now() - interval '5 minutes'
    returning m.conversation_id, m.body
  )
  select s.endpoint, s.p256dh, s.auth,
         case when c.is_group then nm || ' in ' || coalesce(c.title, 'a group') else nm end,
         left(mine.body, 140), '/messages/' || mine.conversation_id
    from mine
    join conversations c on c.id = mine.conversation_id
    join conversation_members cm on cm.conversation_id = mine.conversation_id and cm.user_id <> me
    join push_subscriptions s on s.user_id = cm.user_id;

  return query
  with mine as (
    update notifications n set pushed = true
     where n.actor = me and n.user_id <> me and not n.pushed and n.created_at > now() - interval '5 minutes'
    returning n.user_id, n.body, n.link
  )
  select s.endpoint, s.p256dh, s.auth, 'PsyCircle'::text, mine.body, coalesce(mine.link, '/notifications')
    from mine join push_subscriptions s on s.user_id = mine.user_id;
end $$;
grant execute on function claim_my_pushes() to authenticated;

-- Lets the server drop a device whose subscription has expired.
create or replace function drop_push_subscription(ep text) returns void
language sql security definer set search_path = public as $$ delete from push_subscriptions where endpoint = ep; $$;
grant execute on function drop_push_subscription(text) to authenticated;
