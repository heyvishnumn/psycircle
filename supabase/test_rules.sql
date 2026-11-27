-- Behaviour tests for PsyCircle database rules. Run against a scratch database.
\set ON_ERROR_STOP 0
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on schema storage to authenticated;
grant execute on all functions in schema public to authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','asha@x.in','{"full_name":"Asha Rao"}'),
 ('00000000-0000-0000-0000-00000000000b','ben@x.in','{"full_name":"Ben Thomas"}'),
 ('00000000-0000-0000-0000-00000000000c','chitra@x.in','{"full_name":"Chitra M"}'),
 ('00000000-0000-0000-0000-00000000000d','dev@x.in','{"full_name":"Asha Rao"}'),
 ('00000000-0000-0000-0000-00000000000e','esha@x.in','{}');
update profiles set role='registered', consent_at=now() where id='00000000-0000-0000-0000-00000000000a';
update profiles set role='unregistered' where id='00000000-0000-0000-0000-00000000000b';
update profiles set role='student' where id='00000000-0000-0000-0000-00000000000c';
-- reporters c,d,e have been members 8+ days
update profiles set created_at = now() - interval '8 days' where id in ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000e');
\echo == usernames auto-generated and unique
select username from profiles order by username;

create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', u, false); $$;
set role authenticated;

\echo == B cannot message A before connecting (expect error)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select start_direct_chat('00000000-0000-0000-0000-00000000000a');
\echo == B requests, A accepts, then chat works
insert into connections (requester, addressee) values ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000a');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update connections set status='accepted' where addressee = auth.uid();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select start_direct_chat('00000000-0000-0000-0000-00000000000a') is not null as chat_created;
insert into messages (conversation_id, sender, body) select conversation_id, auth.uid(), 'Hello Asha' from conversation_members where user_id = auth.uid() limit 1;
\echo == C (not a member) cannot read that chat (expect 0)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select count(*) from messages;
\echo == after A blocks B, B can no longer send (expect RLS error)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into messages (conversation_id, sender, body) select conversation_id, auth.uid(), 'still there?' from conversation_members where user_id = auth.uid() limit 1;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from blocks;

\echo == referrals: B -> A ok; A -> B fails (B not registered); C (student) cannot send
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'Adult anxiety');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'x');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'x');

\echo == member cannot make themselves admin (expect f)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update profiles set is_admin = true where id = auth.uid();
select is_admin from profiles where id = auth.uid();
\echo == username change: first ok, second within 14 days fails
update profiles set username = 'ben.t' where id = auth.uid();
update profiles set username = 'ben.thomas' where id = auth.uid();
select username from profiles where id = auth.uid();

\echo == 3 reports from 7+ day members put B on hold
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into reports (reporter, reported, reason, description) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Spam or promotion', 'Keeps posting ads for courses');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into reports (reporter, reported, reason, description) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Spam or promotion', 'Same course advertisement again');
select status from profiles where id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
insert into reports (reporter, reported, reason, description) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Spam or promotion', 'Unsolicited promotional messages');
select status from profiles where id = '00000000-0000-0000-0000-00000000000b';
\echo == held B cannot post (expect RLS error)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into posts (author, body) values (auth.uid(), 'hi');
select kind, body from notifications where user_id = auth.uid();

\echo == voice rooms: listener cannot promote self; host can promote
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into rooms (id, host, title) values ('00000000-0000-0000-0000-0000000000f1', auth.uid(), 'Burnout chat');
insert into room_participants (room_id, user_id, role) values ('00000000-0000-0000-0000-0000000000f1', auth.uid(), 'host');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into room_participants (room_id, user_id, role) values ('00000000-0000-0000-0000-0000000000f1', auth.uid(), 'speaker');
insert into room_participants (room_id, user_id, role) values ('00000000-0000-0000-0000-0000000000f1', auth.uid(), 'listener');
update room_participants set role = 'speaker' where user_id = auth.uid();
update room_participants set hand_raised = true where user_id = auth.uid();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update room_participants set role = 'speaker', hand_raised = false where user_id = '00000000-0000-0000-0000-00000000000c';
select role, hand_raised from room_participants where user_id = '00000000-0000-0000-0000-00000000000c';

\echo == data export has profile
select (export_my_data()->'profile'->>'username') as exported;

\echo == rooms readable without policy loop; private room hidden from non-invitees
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into rooms (host, title, is_private) values (auth.uid(), 'Private circle', true) returning title;
select count(*) as a_sees from rooms;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select count(*) as c_sees_public_only from rooms;
