-- Behaviour tests for chat pins and unread counts (fix 039). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into connections (requester, addressee, status) select '00000000-0000-0000-0000-00000000000a', id, 'accepted' from profiles where id <> '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select pg_temp.u('a');
select start_direct_chat('00000000-0000-0000-0000-00000000000b') as cb \gset
select start_direct_chat('00000000-0000-0000-0000-00000000000c') as cc \gset
select start_direct_chat('00000000-0000-0000-0000-00000000000d') as cd \gset
select start_direct_chat('00000000-0000-0000-0000-00000000000e') as ce \gset
\echo == B sends A two messages, C one: unread counts (expect b 2, c 1)
reset role; update conversation_members set last_read_at = now() - interval '1 hour'; set role authenticated;
select pg_temp.u('b'); insert into messages (conversation_id, sender, body) values (:'cb', auth.uid(), 'one'), (:'cb', auth.uid(), 'two');
select pg_temp.u('c'); insert into messages (conversation_id, sender, body) values (:'cc', auth.uid(), 'hi');
select pg_temp.u('a'); select (conversation_id = :'cb') as is_b, unread from my_unread_counts() order by unread desc;
\echo == A reads B: only C left (expect 1 row, unread 1)
select mark_chat_read(:'cb'); select count(*), sum(unread) from my_unread_counts();
\echo == A pins 4 chats: oldest pin (B) drops (expect 3 pinned, b not pinned)
select pin_chat(:'cb', true); select pin_chat(:'cc', true); select pin_chat(:'cd', true); select pin_chat(:'ce', true);
select count(*) filter (where pinned_at is not null) as pinned, bool_or(conversation_id = :'cb' and pinned_at is not null) as b_pinned from conversation_members where user_id = auth.uid();
\echo == pins are personal: B row is not pinned (expect 0)
reset role; select count(*) from conversation_members where user_id = '00000000-0000-0000-0000-00000000000b' and pinned_at is not null; set role authenticated;
\echo == unpin works (expect 2); cannot pin a chat you are not in (expect error)
select pin_chat(:'ce', false); select count(*) from conversation_members where user_id = auth.uid() and pinned_at is not null;
select pg_temp.u('d'); select pin_chat(:'cb', true);
