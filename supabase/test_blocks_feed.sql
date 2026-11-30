-- Behaviour tests for blocking in the feed (fix 014). Run against a scratch database after schema.sql.
-- A blocks B. C is a bystander. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into posts (id, author, body) values
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','post by A'),
 ('bbbbbbbb-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','post by B'),
 ('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','post by C');
-- Before the block, B commented and liked on C's post, and C commented on A's post.
insert into comments (post_id, author, body) values
 ('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','B on C'),
 ('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','A on C'),
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','C on A');
insert into post_likes values ('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b'),('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a');
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b');
set role authenticated;
\echo == B (blocked) sees posts: expect B, C (not A)
select pg_temp.u('b'); select string_agg(body, ', ' order by body) from posts;
\echo == A (blocker) sees posts: expect A, C (not B)
select pg_temp.u('a'); select string_agg(body, ', ' order by body) from posts;
\echo == A sees comments: expect "A on C, C on A" (none by B)
select string_agg(body, ', ' order by body) from comments;
\echo == B sees comments: expect "A on C" hidden, "C on A" hidden (post hidden) -> "B on C"
select pg_temp.u('b'); select string_agg(body, ', ' order by body) from comments;
\echo == A sees likes on C post: expect 1 (own only)
select pg_temp.u('a'); select count(*) from post_likes;
\echo == B sees likes on C post: expect 1 (own only)
select pg_temp.u('b'); select count(*) from post_likes;
\echo == C (bystander) sees everything: 3 posts, 3 comments, 2 likes
select pg_temp.u('c'); select (select count(*) from posts), (select count(*) from comments), (select count(*) from post_likes);
\echo == B cannot comment on A post (expect error)
select pg_temp.u('b'); insert into comments (post_id, author, body) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'sneak');
\echo == B cannot like A post (expect error)
insert into post_likes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
\echo == A cannot comment on or like B post (expect 2 errors)
select pg_temp.u('a'); insert into comments (post_id, author, body) values ('bbbbbbbb-0000-0000-0000-000000000001', auth.uid(), 'x');
insert into post_likes values ('bbbbbbbb-0000-0000-0000-000000000001', auth.uid());
\echo == B can still comment on and like C post (ok)
select pg_temp.u('b'); insert into comments (post_id, author, body) values ('cccccccc-0000-0000-0000-000000000001', auth.uid(), 'B again');
delete from post_likes where user_id = auth.uid(); insert into post_likes values ('cccccccc-0000-0000-0000-000000000001', auth.uid());
\echo == After unblock, B sees A post again: expect 3
reset role; delete from blocks; set role authenticated;
select pg_temp.u('b'); select count(*) from posts;
