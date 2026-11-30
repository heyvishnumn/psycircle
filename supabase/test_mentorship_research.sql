-- Behaviour tests for mentorship and the research board (fix 015). Run against a scratch database after schema.sql.
-- R = registered psychologist (mentor), S = student, T = second student, X = blocked by R. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','r@x.in','{"full_name":"Rhea"}'),
 ('00000000-0000-0000-0000-00000000000b','s@x.in','{"full_name":"Sam"}'),
 ('00000000-0000-0000-0000-00000000000c','t@x.in','{"full_name":"Tara"}'),
 ('00000000-0000-0000-0000-00000000000d','x@x.in','{"full_name":"Xavi"}');
update profiles set status='active', role='student';
update profiles set role='registered' where id='00000000-0000-0000-0000-00000000000a';
update profiles set role='researcher' where id='00000000-0000-0000-0000-00000000000d';
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000d');
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
set role authenticated;

\echo == Student S cannot offer to mentor (expect error)
select pg_temp.u('b'); insert into mentor_offers (user_id, topics) values (auth.uid(), '{Career guidance}');
\echo == R offers to mentor (ok)
select pg_temp.u('a'); insert into mentor_offers (user_id, topics, note) values (auth.uid(), '{Career guidance,Thesis writing}', 'Happy to help');
\echo == S sees 1 offer; X (blocked by R) sees 0
select pg_temp.u('b'); select count(*) from mentor_offers;
select pg_temp.u('d'); select count(*) from mentor_offers;
\echo == X cannot ask R (expect error)
insert into mentor_requests (mentee, mentor, topic, message) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'Career guidance', 'Could you guide me please?');
\echo == S asks R (ok), and cannot ask twice (expect error)
select pg_temp.u('b');
insert into mentor_requests (mentee, mentor, topic, message) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'Thesis writing', 'I need help picking a thesis topic.');
insert into mentor_requests (mentee, mentor, topic, message) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'Career guidance', 'Second request, same mentor.');
\echo == S cannot accept their own request (expect error)
update mentor_requests set status='accepted';
\echo == T cannot see the request of S: expect 0
select pg_temp.u('c'); select count(*) from mentor_requests;
\echo == R got a notification: expect 1 mentorship
select pg_temp.u('a'); select count(*) from notifications where kind='mentorship';
\echo == R cannot edit the message (expect error)
update mentor_requests set message='changed by mentor ok?';
\echo == R accepts: S and R become connected, S is notified, no "wants to connect" notification
update mentor_requests set status='accepted';
select are_connected('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b') as connected;
select pg_temp.u('b'); select body from notifications where kind in ('mentorship','connection') order by created_at;
\echo == S can now open a chat with R (expect a uuid, not null)
select start_direct_chat('00000000-0000-0000-0000-00000000000a') is not null as chat_ok;
\echo == S ends the mentorship (ok), status ended
update mentor_requests set status='ended'; select status from mentor_requests;
\echo == R pauses offer; T cannot ask (expect error)
select pg_temp.u('a'); update mentor_offers set open=false where user_id=auth.uid();
select pg_temp.u('c'); insert into mentor_requests (mentee, mentor, topic, message) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'Career guidance', 'Hello, can you mentor me?');
\echo == Decline path: R reopens, T asks, R declines with a note, T notified
select pg_temp.u('a'); update mentor_offers set open=true where user_id=auth.uid();
select pg_temp.u('c'); insert into mentor_requests (mentee, mentor, topic, message) values (auth.uid(), '00000000-0000-0000-0000-00000000000a', 'Career guidance', 'Hello, can you mentor me?');
select pg_temp.u('a'); update mentor_requests set status='declined', response_note='Full this month' where mentee='00000000-0000-0000-0000-00000000000c';
select pg_temp.u('c'); select status, response_note from mentor_requests; select body from notifications where kind='mentorship';
\echo == T is not connected to R after a decline: expect f
select are_connected('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c');

\echo ---- Research board
\echo == X posts a call for participants (ok); S posts (ok)
select pg_temp.u('d'); insert into research_posts (author, kind, title, body, topic) values (auth.uid(), 'participants', 'Sleep and stress survey', 'Looking for 18-25 year olds for a 10 minute online survey.', 'research');
select pg_temp.u('b'); insert into research_posts (author, kind, title, body, topic, link) values (auth.uid(), 'coauthor', 'Co-author for a review', 'Seeking a co-author for a scoping review on screen time.', 'child', 'https://example.org/x');
\echo == bad link rejected (expect error)
insert into research_posts (author, kind, title, body, link) values (auth.uid(), 'coauthor', 'Bad link post', 'This one has a javascript link in it.', 'javascript:alert(1)');
\echo == S sees 2 posts; R (blocked X) sees 1; X (blocked by R) sees 2
select count(*) from research_posts;
select pg_temp.u('a'); select count(*) from research_posts;
select pg_temp.u('d'); select count(*) from research_posts;
\echo == S cannot edit or delete the post by X: expect 0 rows changed
select pg_temp.u('b');
with u as (update research_posts set title='hacked title' where kind='participants' returning 1) select count(*) from u;
with d as (delete from research_posts where kind='participants' returning 1) select count(*) from d;
\echo == S closes own post: expect 1
with u as (update research_posts set open=false where author=auth.uid() returning 1) select count(*) from u;
\echo == export includes the new keys: expect t t t
select (export_my_data() ? 'mentor_requests'), (export_my_data() ? 'research_posts'), (export_my_data() ? 'exported_at');
