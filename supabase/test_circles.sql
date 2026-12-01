-- Behaviour tests for supervision circles (fix 035). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
-- A is connected to B, C and D. E is a stranger.
insert into connections (requester, addressee, status) values
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','accepted'),
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c','accepted'),
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000d','accepted');
set role authenticated;
select pg_temp.u('a');
\echo == create without agreeing fails (expect error)
select create_circle('CBT practitioners', null, 'peer', 14, now() + interval '2 days', 60, 'Asia/Kolkata', false);
\echo == A creates a fortnightly circle
select create_circle('CBT practitioners, Bengaluru', 'Hard cases', 'peer', 14, now() + interval '2 days', 60, 'Asia/Kolkata', true) as cid \gset
select name, every_days, lead = auth.uid() as i_lead, conversation_id is not null as has_chat from circles;
\echo == next meeting is planned as a private scheduled room (expect 1, private, circle)
select count(*), bool_and(is_private), bool_and(circle_id = :'cid') from scheduled_rooms;
\echo == A invites B and C; inviting E (not connected) fails (expect error)
insert into circle_invites (circle_id, user_id, invited_by) values (:'cid','00000000-0000-0000-0000-00000000000b', auth.uid()), (:'cid','00000000-0000-0000-0000-00000000000c', auth.uid());
insert into circle_invites (circle_id, user_id, invited_by) values (:'cid','00000000-0000-0000-0000-00000000000e', auth.uid());
\echo == B sees the circle (invited), E sees nothing, B cannot see the meeting yet
select pg_temp.u('b'); select count(*) as b_circles from circles; select count(*) as b_meetings from scheduled_rooms;
select body from notifications where user_id = auth.uid();
select pg_temp.u('e'); select count(*) as e_circles from circles; select count(*) as e_members from circle_members;
\echo == B cannot invite (not lead) (expect error)
select pg_temp.u('b');
insert into circle_invites (circle_id, user_id, invited_by) values (:'cid','00000000-0000-0000-0000-00000000000d', auth.uid());
\echo == B joins (agreeing) and gets chat + meeting + RSVP
select join_circle(:'cid', true);
select count(*) as b_meetings from scheduled_rooms;
select count(*) as b_rsvps from scheduled_room_rsvps where user_id = auth.uid();
select count(*) as in_chat from conversation_members cm join circles c on c.conversation_id = cm.conversation_id where cm.user_id = auth.uid();
\echo == C declines
select pg_temp.u('c'); delete from circle_invites where user_id = auth.uid(); select count(*) as c_circles from circles;
\echo == B (a member, not the lead) starts the meeting; A is let in; next meeting is planned 14 days later
select pg_temp.u('b');
select start_scheduled_room((select id from scheduled_rooms where room_id is null)) as rid \gset
select host = auth.uid() as b_hosts, circle_id = :'cid' as circle_room from rooms where id = :'rid';
select count(*) as invites_for_a from room_invites where room_id = :'rid';
select count(*) as meetings, round(extract(epoch from max(starts_at) - min(starts_at)) / 86400) as gap_days from scheduled_rooms;
\echo == E cannot start a circle meeting (expect error)
select pg_temp.u('e'); select start_scheduled_room((select id from scheduled_rooms where room_id is null limit 1));
\echo == A changes to weekly: meeting re-planned, B told
select pg_temp.u('a');
select update_circle(:'cid', 'CBT practitioners, Bengaluru', 'Hard cases', 'peer', 7, now() + interval '3 days', 90, 'Asia/Kolkata');
select count(*) filter (where room_id is null and cancelled_at is null) as pending, max(duration_min) from scheduled_rooms;
select pg_temp.u('b'); select body from notifications where user_id = auth.uid() and kind = 'circle' order by created_at;
\echo == B cannot remove A (expect error); A removes nobody else; A leaves -> B becomes lead and hosts the next meeting
select remove_circle_member(:'cid', '00000000-0000-0000-0000-00000000000a');
select pg_temp.u('a'); select leave_circle(:'cid');
select pg_temp.u('b'); select lead = auth.uid() as b_leads from circles;
select host = auth.uid() as b_hosts_next from scheduled_rooms where room_id is null and cancelled_at is null;
\echo == A no longer sees the circle or its chat
select pg_temp.u('a'); select count(*) as a_circles from circles;
\echo == capacity: 8 seats
reset role;
insert into auth.users (id, email, raw_user_meta_data) select ('10000000-0000-0000-0000-00000000000'||i)::uuid, i||'@y.in', '{"full_name":"P"}' from generate_series(1,9) i;
update profiles set status='active';
insert into connections (requester, addressee, status) select '00000000-0000-0000-0000-00000000000b', ('10000000-0000-0000-0000-00000000000'||i)::uuid, 'accepted' from generate_series(1,9) i;
set role authenticated;
select pg_temp.u('b');
insert into circle_invites (circle_id, user_id, invited_by) select :'cid', ('10000000-0000-0000-0000-00000000000'||i)::uuid, auth.uid() from generate_series(1,7) i;
select circle_seats_taken(:'cid') as seats;
insert into circle_invites (circle_id, user_id, invited_by) values (:'cid', '10000000-0000-0000-0000-000000000008', auth.uid());
\echo == B ends the circle: meeting cancelled
select end_circle(:'cid');
select archived_at is not null as ended from circles;
select count(*) filter (where room_id is null and cancelled_at is null) as pending from scheduled_rooms;
\echo == next-slot maths: weekly 8 PM IST anchor, asked 10 days later -> 14 days after anchor
reset role;
select to_char(circle_next_slot(row(gen_random_uuid(),'x',null,'peer',null,null,7,'2026-12-03 20:00+05:30'::timestamptz,'Asia/Kolkata',60,null,null,now())::circles,
       '2026-12-13 10:00+05:30'::timestamptz) at time zone 'Asia/Kolkata', 'Dy DD Mon HH24:MI') as next;
\echo == tick runs
select circle_tick();
