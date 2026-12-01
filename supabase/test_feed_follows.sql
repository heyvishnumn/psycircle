-- Behaviour tests for topic follows, Helpful and saved posts (fix 018). Run against a scratch database after schema.sql.
-- A blocks B. C is a bystander. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into posts (id, author, body, topic) values
 ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a','post by A','ethics'),
 ('bbbbbbbb-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b','post by B','research'),
 ('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000c','post by C','ethics');
-- Before the block: B marked C's post helpful and saved A's post.
insert into post_helpful values ('cccccccc-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000b');
insert into saved_posts values ('00000000-0000-0000-0000-00000000000b','aaaaaaaa-0000-0000-0000-000000000001');
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b');
set role authenticated;

\echo == C follows ethics and research, sees only own follows: expect 2
select pg_temp.u('c'); insert into topic_follows (user_id, topic) values (auth.uid(),'ethics'),(auth.uid(),'research');
select count(*) from topic_follows;
\echo == A sees none of C follows: expect 0
select pg_temp.u('a'); select count(*) from topic_follows;
\echo == A cannot add a follow for C (expect error)
insert into topic_follows (user_id, topic) values ('00000000-0000-0000-0000-00000000000c','jobs');
\echo == Following an unknown topic fails (expect error)
insert into topic_follows (user_id, topic) values (auth.uid(),'nope');

\echo == A marks C post helpful (ok), sees 1 helpful (own, B is hidden)
insert into post_helpful (post_id, user_id) values ('cccccccc-0000-0000-0000-000000000001', auth.uid());
select count(*) from post_helpful;
\echo == C sees 2 helpful marks on own post
select pg_temp.u('c'); select count(*) from post_helpful;
\echo == C cannot mark helpful as someone else (expect error)
insert into post_helpful values ('aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-00000000000a');
\echo == B cannot mark A post helpful (expect error)
select pg_temp.u('b'); insert into post_helpful (post_id, user_id) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
\echo == A cannot mark B post helpful (expect error)
select pg_temp.u('a'); insert into post_helpful (post_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000001', auth.uid());

\echo == C saves A post (ok), A cannot see C saved it: expect 0
select pg_temp.u('c'); insert into saved_posts (user_id, post_id) values (auth.uid(),'aaaaaaaa-0000-0000-0000-000000000001');
select pg_temp.u('a'); select count(*) from saved_posts;
\echo == B cannot save A post now (expect error)
select pg_temp.u('b'); insert into saved_posts (user_id, post_id) values (auth.uid(),'bbbbbbbb-0000-0000-0000-000000000001'), (auth.uid(),'aaaaaaaa-0000-0000-0000-000000000001');
\echo == B Saved list joined with posts: expect 0 (A post hidden by block)
select count(*) from saved_posts s join posts p on p.id = s.post_id;
\echo == B can unsave it anyway: expect 0 left
delete from saved_posts where post_id = 'aaaaaaaa-0000-0000-0000-000000000001';
select count(*) from saved_posts;
\echo == Data export includes the new lists: expect 2|0|1 (C follows 2 topics, marked none helpful, saved 1)
select pg_temp.u('c'); select jsonb_array_length(d->'topics_followed'), jsonb_array_length(d->'marked_helpful'), jsonb_array_length(d->'saved_posts') from export_my_data() d;
\echo == Deleting A post clears its saves and helpful marks: expect 0 0
reset role; delete from posts where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select (select count(*) from saved_posts where post_id='aaaaaaaa-0000-0000-0000-000000000001'), (select count(*) from post_helpful where post_id='aaaaaaaa-0000-0000-0000-000000000001');
