-- Behaviour tests for polls (fix 032). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000a1','pa@x.in','{"full_name":"Poll Asha"}'),
 ('00000000-0000-0000-0000-0000000000b1','pb@x.in','{"full_name":"Poll Ben"}'),
 ('00000000-0000-0000-0000-0000000000c1','pc@x.in','{"full_name":"Poll Chitra"}');
update profiles set status='active' where id::text like '%00000000000_1';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000'||x||'1', false); $$;
set role authenticated;
select pg_temp.u('a');
\echo == too few choices (expect PH_POLL: A poll needs 2 to 4 choices)
select create_poll_post('Q?', 'clinical', array['Only one', '  '], 3);
\echo == duplicate choices (expect PH_POLL: Each poll choice must be different)
select create_poll_post('Q?', 'clinical', array['BDI-II', 'bdi-ii'], 3);
\echo == bad duration (expect PH_POLL: A poll can run for 1, 3, 7 or 14 days)
select create_poll_post('Q?', 'clinical', array['A', 'B'], 5);
\echo == blocked word in a choice (expect PH_GUIDELINES)
select create_poll_post('Q?', 'clinical', array['fine', 'chutiya'], 3);
\echo == good poll is created (1 post, 3 choices in order)
select create_poll_post('Which depression scale do you use most?', 'clinical', array['PHQ-9', ' BDI-II ', 'HAM-D', ''], 3) is not null as created;
select position, label, votes from poll_options order by position;
\echo == members cannot add choices directly (expect permission denied)
insert into poll_options (post_id, position, label) select id, 4, 'sneaky' from posts limit 1;
\echo == members cannot write votes directly (expect permission denied)
insert into poll_votes (post_id, user_id, option_id) select post_id, auth.uid(), id from poll_options limit 1;
\echo == members cannot move the closing time (expect permission denied)
update posts set poll_closes_at = now() + interval '90 days';
select pg_temp.u('b');
\echo == B votes PHQ-9, then changes to HAM-D (PHQ-9 0, HAM-D 1)
select poll_vote(o.post_id, o.id) from poll_options o where label = 'PHQ-9';
select poll_vote(o.post_id, o.id) from poll_options o where label = 'HAM-D';
select label, votes from poll_options order by position;
\echo == B sees only own vote (1 row)
select count(*) from poll_votes;
select pg_temp.u('c');
select poll_vote(o.post_id, o.id) from poll_options o where label = 'HAM-D';
\echo == C sees only own vote, not the other vote (1); totals HAM-D 2
select count(*) from poll_votes;
select label, votes from poll_options where label = 'HAM-D';
\echo == C takes vote back (HAM-D 1)
select poll_vote(post_id, null) from poll_options limit 1;
select label, votes from poll_options where label = 'HAM-D';
\echo == choice from another poll is refused
select pg_temp.u('a');
select create_poll_post('Second poll', 'general', array['Yes', 'No'], 1) is not null;
select pg_temp.u('c');
select poll_vote((select post_id from poll_options where label = 'PHQ-9'), (select id from poll_options where label = 'Yes'));
\echo == C blocks A: C no longer sees the polls (0 posts, 0 choices) and cannot vote
insert into blocks (blocker, blocked) values (auth.uid(), '00000000-0000-0000-0000-0000000000a1');
select count(*) from posts; select count(*) from poll_options;
reset role; select set_config('request.jwt.claim.sub','',false);
select o.post_id as pid, o.id as oid from poll_options o where label = 'PHQ-9' \gset
set role authenticated; select pg_temp.u('c');
select poll_vote(:'pid', :'oid');
\echo == B cannot end the other member poll (still open: t)
select pg_temp.u('b');
select poll_end(:'pid');
select poll_closes_at > now() from posts where id = :'pid';
\echo == A ends it (closed: t); B can no longer vote (expect PH_POLL: This poll has closed)
select pg_temp.u('a');
select poll_end(:'pid');
select poll_closes_at <= now() from posts where id = :'pid';
select pg_temp.u('b');
select poll_vote(:'pid', :'oid');
\echo == flagged word in a choice: post saved and queued for review (1 open flag)
select pg_temp.u('a');
select create_poll_post('Thoughts?', 'general', array['ok', 'this is shit'], 1) is not null;
reset role;
select source, matched from moderation_flags where status = 'open' and excerpt like '%Poll:%';
\echo == deleting the post removes its poll (0 choices left for that post)
delete from posts where id = :'pid';
select count(*) from poll_options where post_id = :'pid';
\echo == totals published for live updates (poll_options)
select tablename from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'poll_options';
