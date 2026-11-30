-- Behaviour tests for like / Helpful alerts (fix 021). Run against a scratch database after schema.sql.
-- A writes a post. B likes it and marks it helpful. C is blocked by A. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into posts (id, author, body, topic) values
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','A long post by Asha about supervision   and boundaries in early practice, with more words after sixty characters','ethics');
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c');
set role authenticated;

\echo == B likes A post: expect A gets 1 like alert, actor B, body starts "Ben liked your post"
select pg_temp.u('b'); insert into post_likes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
reset role;
select kind, actor = '00000000-0000-0000-0000-00000000000b' as actor_is_b, body, link from notifications where user_id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;

\echo == B marks it Helpful: expect a helpful alert too (2 total)
select pg_temp.u('b'); insert into post_helpful values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
reset role; select kind, body from notifications where user_id = '00000000-0000-0000-0000-00000000000a' order by kind; set role authenticated;

\echo == B unlikes and likes again: still 2 alerts (no repeat)
select pg_temp.u('b');
delete from post_likes where post_id = 'aaaaaaaa-0000-0000-0000-000000000001' and user_id = auth.uid();
insert into post_likes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
reset role; select count(*) from notifications where user_id = '00000000-0000-0000-0000-00000000000a'; set role authenticated;

\echo == A likes own post: still 2 alerts (none for yourself)
select pg_temp.u('a'); insert into post_likes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
reset role; select count(*) from notifications where user_id = '00000000-0000-0000-0000-00000000000a'; set role authenticated;

\echo == C (blocked by A) cannot like A post (expect error), still 2 alerts
select pg_temp.u('c'); insert into post_likes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
reset role; select count(*) from notifications where user_id = '00000000-0000-0000-0000-00000000000a'; set role authenticated;

\echo == A has a phone subscribed; B push claim returns both alerts for A phone: expect 2, then 0 on a second claim
reset role; insert into push_subscriptions values ('https://push.example/a','00000000-0000-0000-0000-00000000000a','k','s');
set role authenticated; select pg_temp.u('b');
select count(*) from claim_my_pushes();
select count(*) from claim_my_pushes();
reset role;

\echo == Reactions and comments are in the live publication: expect comments, post_helpful, post_likes
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and tablename in ('post_likes','post_helpful','comments') order by 1;
