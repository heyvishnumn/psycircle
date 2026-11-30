-- Behaviour tests for feedback + usage counts (fix 020). Run against a scratch database after schema.sql.
-- A is an admin, B and C are members. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}');
update profiles set status='active';
update profiles set is_admin = true where id = '00000000-0000-0000-0000-00000000000a';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
set role authenticated;
\echo == B sends feedback (ok), and cannot send as C or pre-mark resolved (expect 2 errors)
select pg_temp.u('b');
insert into feedback (user_id, category, message, page, device) values (auth.uid(), 'problem', 'Mute button does nothing', '/rooms/x', 'Android · Chrome');
insert into feedback (user_id, category, message) values ('00000000-0000-0000-0000-00000000000c', 'idea', 'pretend to be C');
insert into feedback (user_id, category, message, status) values (auth.uid(), 'idea', 'sneaky resolved', 'resolved');
\echo == C sends one, sees only own: expect 1
select pg_temp.u('c'); insert into feedback (user_id, category, message) values (auth.uid(), 'idea', 'Dark mode please'); select count(*) from feedback;
\echo == C cannot change status: expect UPDATE 0
update feedback set status = 'resolved';
\echo == admin sees both: expect 2
select pg_temp.u('a'); select count(*) from feedback;
\echo == admin marks resolved but cannot rewrite message: expect "resolved | Dark mode please | t"
update feedback set status = 'resolved', message = 'edited' where category = 'idea';
select status, message, updated_at is not null from feedback where category = 'idea';
\echo == screenshots: B uploads to own folder ok, into the folder of C fails (1 error); C cannot see it; admin can
select pg_temp.u('b');
insert into storage.objects (bucket_id, name) values ('feedback', '00000000-0000-0000-0000-00000000000b/shot.png');
insert into storage.objects (bucket_id, name) values ('feedback', '00000000-0000-0000-0000-00000000000c/shot.png');
select pg_temp.u('c'); select count(*) as c_sees_expect_0 from storage.objects where bucket_id = 'feedback';
select pg_temp.u('a'); select count(*) as admin_sees_expect_1 from storage.objects where bucket_id = 'feedback';
\echo == presence ticks the active box for today once, members cannot read it (expect 1 error)
select pg_temp.u('b'); select touch_presence(); select touch_presence();
select pg_temp.u('c'); select touch_presence();
select * from activity_days;
\echo == non-admin cannot read usage (expect error)
select admin_usage(7);
\echo == admin usage, 7 days: expect signups 3, active 2, members 3, 7 daily rows, today active 2
select pg_temp.u('a');
select admin_usage(7)->'totals' as totals, jsonb_array_length(admin_usage(7)->'daily') as days, admin_usage(7)->'daily'->6->>'active' as today_active;
\echo == range is clamped to 1..90: expect 90
select admin_usage(500)->>'days';
\echo == 21st feedback in a day is refused (expect 1 error after 19 more)
select pg_temp.u('b');
insert into feedback (user_id, category, message) select auth.uid(), 'other', 'note number ' || g from generate_series(1, 19) g;
select count(*) as b_has_expect_20 from feedback;
insert into feedback (user_id, category, message) values (auth.uid(), 'other', 'one too many');
reset role;
\echo == deleting B removes their feedback and activity: expect 1 | 1
delete from auth.users where id = '00000000-0000-0000-0000-00000000000b';
select (select count(*) from feedback), (select count(*) from activity_days);
