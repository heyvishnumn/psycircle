-- Behaviour tests for the events calendar (fix 017). Run against a scratch database after schema.sql.
-- A hosts events. B blocked A. C, D, E are members of 8+ days. F is on hold. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha"}'),
 ('00000000-0000-0000-0000-00000000000f','f@x.in','{"full_name":"Farah"}');
update profiles set status='active';
update profiles set status='on_hold' where id='00000000-0000-0000-0000-00000000000f';
update profiles set created_at = now() - interval '8 days' where id in ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000e');
insert into blocks values ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000a');
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
set role authenticated;

\echo == A posts an online webinar and an in-person workshop: expect 2 rows inserted
select pg_temp.u('a');
insert into events (id, host, title, starts_at, format, link, topics, city) values
 ('eeeeeeee-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','CBT for anxiety', now() + interval '50 minutes','online','https://meet.example.com/x','{clinical}',null),
 ('eeeeeeee-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a','Play therapy workshop', now() + interval '3 days','in_person',null,'{child}','Chennai');
\echo == in-person event without a city or venue: expect ERROR (check)
insert into events (host, title, starts_at, format) values ('00000000-0000-0000-0000-00000000000a','No place', now() + interval '1 day','in_person');
\echo == link must be http(s): expect ERROR (check)
insert into events (host, title, starts_at, link) values ('00000000-0000-0000-0000-00000000000a','Bad link', now() + interval '1 day','javascript:alert(1)');
\echo == posting as someone else: expect ERROR (row-level security)
insert into events (host, title, starts_at) values ('00000000-0000-0000-0000-00000000000c','Fake', now() + interval '1 day');
\echo == F (on hold) cannot post: expect ERROR
select pg_temp.u('f');
insert into events (host, title, starts_at) values ('00000000-0000-0000-0000-00000000000f','Held', now() + interval '1 day');

\echo == B (blocked A) sees no events from A: expect 0
select pg_temp.u('b'); select count(*) from events;
\echo == B cannot go to A event: expect ERROR
insert into event_going (event_id, user_id) values ('eeeeeeee-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b');

\echo == C and D go (C with 1h reminder, D with 1d reminder); going_count: expect 2
select pg_temp.u('c'); insert into event_going (event_id, user_id, remind) values ('eeeeeeee-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','1h');
select pg_temp.u('d'); insert into event_going (event_id, user_id, remind) values ('eeeeeeee-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000d','1d');
select going_count from events where id='eeeeeeee-0000-0000-0000-000000000001';
\echo == C cannot add D: expect ERROR
select pg_temp.u('c'); insert into event_going (event_id, user_id) values ('eeeeeeee-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000d');
\echo == host cannot fake going_count (ERROR permission denied) or hide flag: expect 2, f
select pg_temp.u('a'); update events set going_count = 99 where id='eeeeeeee-0000-0000-0000-000000000001';
update events set hidden = true where id='eeeeeeee-0000-0000-0000-000000000001';
select going_count, hidden from events where id='eeeeeeee-0000-0000-0000-000000000001';
\echo == C cannot edit A event: expect UPDATE 0
select pg_temp.u('c'); update events set title='hacked' where id='eeeeeeee-0000-0000-0000-000000000001';

\echo == reminders: event starts in 50 min, so both C (1h) and D (1d) are due: expect 2, then 0 on a second call
select deliver_event_reminders();
select deliver_event_reminders();
reset role;
\echo == reminder notifications: expect 2 rows of kind event mentioning "starts in"
select user_id, body from notifications where kind='event' order by user_id;
set role authenticated;

\echo == D leaves; count: expect 1
select pg_temp.u('d'); delete from event_going where event_id='eeeeeeee-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-00000000000d';
select going_count from events where id='eeeeeeee-0000-0000-0000-000000000001';

\echo == reports: A cannot report own event (ERROR); C, D, E report the workshop, it gets hidden
select pg_temp.u('a'); insert into event_reports (event_id, reporter, reason) values ('eeeeeeee-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000a','Spam');
select pg_temp.u('c'); insert into event_reports (event_id, reporter, reason) values ('eeeeeeee-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000c','Spam or promotion');
select pg_temp.u('d'); insert into event_reports (event_id, reporter, reason) values ('eeeeeeee-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000d','Spam or promotion');
\echo == after 2 reports C still sees it: expect 1
select pg_temp.u('c'); select count(*) from events where id='eeeeeeee-0000-0000-0000-000000000002';
select pg_temp.u('e'); insert into event_reports (event_id, reporter, reason) values ('eeeeeeee-0000-0000-0000-000000000002','00000000-0000-0000-0000-00000000000e','Misleading or fake');
\echo == after 3 reports C no longer sees it: expect 0; host A still does: expect 1
select pg_temp.u('c'); select count(*) from events where id='eeeeeeee-0000-0000-0000-000000000002';
select pg_temp.u('a'); select count(*) from events where id='eeeeeeee-0000-0000-0000-000000000002';
\echo == C sees only own report: expect 1
select pg_temp.u('c'); select count(*) from event_reports;
reset role;
\echo == host told: expect 1
select count(*) from notifications where user_id='00000000-0000-0000-0000-00000000000a' and kind='event' and body like '%hidden%';
\echo == admin restores it: expect hidden f
select set_config('request.jwt.claim.sub', '', false);
update profiles set is_admin = true where id='00000000-0000-0000-0000-00000000000e';
set role authenticated; select pg_temp.u('e');
update event_reports set status='dismissed' where event_id='eeeeeeee-0000-0000-0000-000000000002';
update events set hidden=false where id='eeeeeeee-0000-0000-0000-000000000002';
select hidden from events where id='eeeeeeee-0000-0000-0000-000000000002';

\echo == host moves the webinar: C gets a time-changed alert and reminder re-armed: expect 1, f
select pg_temp.u('a'); update events set starts_at = now() + interval '2 days' where id='eeeeeeee-0000-0000-0000-000000000001';
reset role;
select count(*) from notifications where user_id='00000000-0000-0000-0000-00000000000c' and body like 'Time changed%';
select reminded from event_going where user_id='00000000-0000-0000-0000-00000000000c';
\echo == host deletes it: C told it was cancelled: expect 1
set role authenticated; select pg_temp.u('a'); delete from events where id='eeeeeeee-0000-0000-0000-000000000001';
reset role;
select count(*) from notifications where user_id='00000000-0000-0000-0000-00000000000c' and body like 'Cancelled%';
