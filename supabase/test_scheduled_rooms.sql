-- Behaviour tests for scheduled rooms (fix 016). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
-- A is connected to B and C. D blocked A.
insert into connections (requester, addressee, status) values
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b','accepted'),
 ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c','accepted');
insert into blocks values ('00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000a');
set role authenticated;
\echo == A schedules a public room in 10 min and a private one in 2 hours
select pg_temp.u('a');
insert into scheduled_rooms (id, host, title, starts_at) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Journal club', now() + interval '10 minutes');
insert into scheduled_rooms (id, host, title, is_private, starts_at) values ('aaaaaaaa-0000-0000-0000-000000000002', auth.uid(), 'Supervision', true, now() + interval '2 hours');
\echo == past time rejected (expect error)
insert into scheduled_rooms (host, title, starts_at) values (auth.uid(), 'Old', now() - interval '1 hour');
\echo == A invites C to private; inviting D (not connected) fails (expect error)
insert into scheduled_room_invites values ('aaaaaaaa-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000c');
insert into scheduled_room_invites values ('aaaaaaaa-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000d');
\echo == B sees 1 (public only), C sees 2, D (blocked) sees 0
select pg_temp.u('b'); select count(*) from scheduled_rooms;
select pg_temp.u('c'); select count(*) from scheduled_rooms;
select pg_temp.u('d'); select count(*) from scheduled_rooms;
\echo == D cannot RSVP (expect error); B cannot RSVP private (expect error)
insert into scheduled_room_rsvps (sroom_id, user_id) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
select pg_temp.u('b'); insert into scheduled_room_rsvps (sroom_id, user_id) values ('aaaaaaaa-0000-0000-0000-000000000002', auth.uid());
\echo == B going, C remind-me on public; C going to private
insert into scheduled_room_rsvps (sroom_id, user_id) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
select pg_temp.u('c'); insert into scheduled_room_rsvps (sroom_id, user_id, going) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), false);
insert into scheduled_room_rsvps (sroom_id, user_id) values ('aaaaaaaa-0000-0000-0000-000000000002', auth.uid());
\echo == B cannot edit the plan (0 rows); B cannot start it (expect error)
select pg_temp.u('b'); update scheduled_rooms set title='hijack' where id='aaaaaaaa-0000-0000-0000-000000000001';
select start_scheduled_room('aaaaaaaa-0000-0000-0000-000000000001');
\echo == A cannot set soon_sent directly (expect error)
select pg_temp.u('a'); update scheduled_rooms set soon_sent=true where id='aaaaaaaa-0000-0000-0000-000000000001';
\echo == tick: 3 reminders (B, C, host A) for the public room only
select room_reminder_tick();
\echo == second tick: 0
select room_reminder_tick();
reset role;
select user_id, body, link, actor from notifications where link like '/rooms/upcoming/%' order by created_at, body;
\echo == claim with wrong key returns 0 rows; right key returns 0 rows (no push subs) but marks pushed
select count(*) from claim_reminder_pushes('nope');
select count(*) from notifications where actor is null and pushed;
select count(*) from claim_reminder_pushes((select value from app_private where name='reminder_key'));
select count(*) as pushed_now from notifications where actor is null and pushed;
\echo == authenticated cannot read app_private (expect error)
set role authenticated; select * from app_private;
\echo == A moves private room: C told about new time
select pg_temp.u('a'); update scheduled_rooms set starts_at = now() + interval '3 hours' where id='aaaaaaaa-0000-0000-0000-000000000002';
\echo == A starts public room: room live, B + C told live (unless already told by connection alert)
select start_scheduled_room('aaaaaaaa-0000-0000-0000-000000000001') is not null as started;
select count(*) as live_rooms from rooms where live;
\echo == editing after start fails (expect error)
update scheduled_rooms set title='x' where id='aaaaaaaa-0000-0000-0000-000000000001';
\echo == start again returns same room
select (select room_id from scheduled_rooms where id='aaaaaaaa-0000-0000-0000-000000000001') = start_scheduled_room('aaaaaaaa-0000-0000-0000-000000000001') as same;
\echo == A starts private: C gets room invite
select start_scheduled_room('aaaaaaaa-0000-0000-0000-000000000002') is not null;
reset role;
select count(*) as c_invited from room_invites where user_id='00000000-0000-0000-0000-00000000000c';
select p.full_name, n.body from notifications n join profiles p on p.id=n.user_id where n.created_at > now() - interval '1 minute' order by p.full_name, n.body;
\echo == cancel test: new plan, B going, A cancels -> B told
set role authenticated; select pg_temp.u('a');
insert into scheduled_rooms (id, host, title, starts_at) values ('aaaaaaaa-0000-0000-0000-000000000003', auth.uid(), 'Q&A', now() + interval '1 day');
select pg_temp.u('b'); insert into scheduled_room_rsvps (sroom_id, user_id) values ('aaaaaaaa-0000-0000-0000-000000000003', auth.uid());
select pg_temp.u('a'); update scheduled_rooms set cancelled_at = now() where id='aaaaaaaa-0000-0000-0000-000000000003';
\echo == un-cancel fails (expect error)
update scheduled_rooms set cancelled_at = null where id='aaaaaaaa-0000-0000-0000-000000000003';
reset role; select body from notifications where body like '%cancelled%';
