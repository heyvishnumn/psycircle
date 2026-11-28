-- Behaviour tests for PsyHuddle database rules. Run against a scratch database.
\set ON_ERROR_STOP 0
grant usage on schema storage to authenticated;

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

\echo == 002: requester cannot self-accept (expect 0 rows updated / error)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into connections (requester, addressee) values (auth.uid(), '00000000-0000-0000-0000-00000000000a');
update connections set status = 'accepted' where requester = auth.uid();
select status from connections where requester = auth.uid();
\echo == 002: cannot insert pre-accepted connection (expect RLS error)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into connections (requester, addressee, status) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'accepted');
\echo == 002: reverse duplicate request blocked (expect unique error)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into connections (requester, addressee) values (auth.uid(), '00000000-0000-0000-0000-00000000000c');
\echo == 002: cannot move chat membership to another chat (expect permission error)
update conversation_members set conversation_id = gen_random_uuid() where user_id = auth.uid();
\echo == 002: cannot flip 1:1 chat to group (expect permission error)
update conversations set is_group = true;
\echo == 002: reported member cannot see reporters (expect 0) but sees reasons via function
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select count(*) as visible_reports from reports;
select count(*) as reasons from my_report_reasons();
\echo == 002: cannot backdate own join date (expect unchanged)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
update profiles set created_at = '2000-01-01' where id = auth.uid();
select created_at > '2020-01-01' as join_date_protected from profiles where id = auth.uid();
\echo == 002: cannot clear username timer (expect still set after change)
update profiles set username = 'esha.k' where id = auth.uid();
update profiles set username_changed_at = null where id = auth.uid();
select username_changed_at is not null as timer_kept from profiles where id = auth.uid();
\echo == 002: sender cannot accept own referral (expect 0 rows changed)
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
update referrals set status = 'accepted' where sender = auth.uid();
select status from referrals limit 1;
\echo == 002: stale rooms end
reset role;
update room_participants set last_seen = now() - interval '10 minutes';
update rooms set created_at = now() - interval '10 minutes';
select end_stale_rooms();
select count(*) filter (where live) as live_rooms_after from rooms;

\echo == 004 presence: D (connected to E) sees E online; C (not connected) sees nothing; table unreadable; hidden when E turns it off (expect 1,0,error,0)
insert into connections (requester, addressee, status) values ('00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000e','accepted') on conflict do nothing;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select touch_presence();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select count(*) as d_sees_e from get_presence(array['00000000-0000-0000-0000-00000000000e'::uuid]);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select count(*) as c_sees_e from get_presence(array['00000000-0000-0000-0000-00000000000e'::uuid]);
select count(*) as c_reads_table from presence;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
update profiles set show_last_seen = false where id = auth.uid();
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select count(*) as d_sees_e_after_off from get_presence(array['00000000-0000-0000-0000-00000000000e'::uuid]);
reset role;
