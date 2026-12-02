-- Behaviour tests for group chat settings, pins and ticks (fix 038). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into connections (requester, addressee, status) values
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','accepted'),
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c','accepted'),
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000d','accepted');
set role authenticated;
select pg_temp.u('a');
select create_group_chat('Peer group', array['00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000d']::uuid[]) as g \gset
\echo == A (admin) renames and adds a description
select update_group(:'g', '  CBT peer group ', 'Weekly cases, no client names', true);
select title, description, members_visible from conversations;
\echo == B is not admin: rename fails (expect error), direct update fails (expect error)
select pg_temp.u('b');
select update_group(:'g', 'Hijack', null, true);
update conversations set title = 'Hijack';
select title from conversations;
\echo == B sees 4 members while the list is visible
select count(*) as b_sees from conversation_members;
\echo == A hides the member list: B now sees 2 (self + admin A), A still sees 4
select pg_temp.u('a'); select update_group(:'g', 'CBT peer group', 'Weekly cases, no client names', false);
select pg_temp.u('b'); select count(*) as b_sees from conversation_members;
select pg_temp.u('a'); select count(*) as a_sees from conversation_members;
\echo == ticks: A sends; nobody has it yet (expect others 3, not delivered, not read)
insert into messages (conversation_id, sender, body) values (:'g', auth.uid(), 'Hello all');
reset role; update conversation_members set last_delivered_at = now() - interval '1 hour', last_read_at = now() - interval '1 hour'; update messages set created_at = now() - interval '10 minutes'; set role authenticated;
select others, delivered_upto >= (select created_at from messages limit 1) as delivered, read_upto >= (select created_at from messages limit 1) as read from chat_receipts(:'g');
\echo == B, C, D apps open: delivered to all (expect delivered t, read f)
select pg_temp.u('b'); select mark_chats_delivered(); select pg_temp.u('c'); select mark_chats_delivered(); select pg_temp.u('d'); select mark_chats_delivered();
select pg_temp.u('a'); select delivered_upto >= (select created_at from messages limit 1) as delivered, read_upto >= (select created_at from messages limit 1) as read from chat_receipts(:'g');
\echo == B and C read; D has not: still not read (expect f)
select pg_temp.u('b'); select mark_chat_read(:'g'); select pg_temp.u('c'); select mark_chat_read(:'g');
select pg_temp.u('a'); select read_upto >= (select created_at from messages limit 1) as read from chat_receipts(:'g');
\echo == D reads: now read by all (expect t)
select pg_temp.u('d'); select mark_chat_read(:'g');
select pg_temp.u('a'); select read_upto >= (select created_at from messages limit 1) as read from chat_receipts(:'g');
\echo == pins: B pins, then 3 more by A; oldest pin drops (expect 3 pins, first message gone)
select pg_temp.u('b'); select pin_message((select id from messages where body='Hello all'), true);
select pg_temp.u('a');
insert into messages (conversation_id, sender, body) values (:'g', auth.uid(), 'two'), (:'g', auth.uid(), 'three'), (:'g', auth.uid(), 'four');
select pin_message((select id from messages where body='two'), true);
select pin_message((select id from messages where body='three'), true);
select pin_message((select id from messages where body='four'), true);
select count(*) as pins, bool_or(m.body = 'Hello all') as first_still_pinned from pinned_messages p join messages m on m.id = p.message_id;
\echo == direct insert into pins fails (expect error); unpin works (expect 2)
insert into pinned_messages (message_id, conversation_id) values ((select id from messages where body='Hello all'), :'g');
select pin_message((select id from messages where body='four'), false); select count(*) as pins from pinned_messages;
\echo == B cannot remove people (expect error); A removes D; D is notified and loses the chat
select pg_temp.u('b'); select remove_group_member(:'g', '00000000-0000-0000-0000-00000000000d');
select pg_temp.u('a'); select remove_group_member(:'g', '00000000-0000-0000-0000-00000000000d');
select pg_temp.u('d'); select count(*) as d_chats from conversations; select body from notifications where user_id = auth.uid();
\echo == A leaves: someone else becomes admin (expect 1 admin)
select pg_temp.u('a'); delete from conversation_members where conversation_id = :'g' and user_id = auth.uid();
reset role; select count(*) filter (where is_admin) as admins, count(*) as members from conversation_members where conversation_id = :'g';
