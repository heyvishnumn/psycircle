-- Behaviour tests for community guidelines + word filter (fix 030). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}');
update profiles set status='active';
update profiles set is_admin=true where id='00000000-0000-0000-0000-00000000000a';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
set role authenticated;
select pg_temp.u('b');
\echo == clinical post is saved (ok)
insert into posts (author, body) values (auth.uid(), 'Supervision question: client with suicidal ideation, history of sexual abuse and rape. How do you pace trauma work?');
\echo == abusive post is refused (expect PH_GUIDELINES: fuck*)
insert into posts (author, body) values (auth.uid(), 'what the fuuuck is this');
\echo == Hinglish comment refused (expect PH_GUIDELINES)
insert into comments (post_id, author, body) select id, auth.uid(), 'tu chutiya hai' from posts limit 1;
\echo == flagged comment is saved and queued (ok)
insert into comments (post_id, author, body) select id, auth.uid(), 'this is shit advice' from posts limit 1;
\echo == member cannot see flags or word list (expect 0, 0)
select count(*) from moderation_flags; select count(*) from moderation_terms;
\echo == member cannot add words (expect error)
insert into moderation_terms (term, action) values ('test', 'block');
\echo == member cannot review (expect Admins only)
select moderation_review((select id from moderation_flags limit 1), 'remove');
\echo == profile bio with abuse refused (expect PH_GUIDELINES)
update profiles set bio = 'bhenchod' where id = auth.uid();
\echo == editing another field on profile still fine (ok, 1 row)
update profiles set city = 'Pune' where id = auth.uid();
\echo == accepting guidelines works (1)
update profiles set guidelines_accepted_at = now() where id = auth.uid();
select count(*) from profiles where id = auth.uid() and guidelines_accepted_at is not null;
select pg_temp.u('a');
\echo == admin sees 1 open flag on the comment, with matched word shit
select source, matched, status from moderation_flags;
\echo == admin got a notification (1)
select count(*) from notifications where user_id = auth.uid() and link = '/admin?tab=flagged';
\echo == admin adds a word, then it blocks (expect PH_GUIDELINES: badword)
insert into moderation_terms (term, action) values ('badword', 'block');
select pg_temp.u('b'); insert into posts (author, body) values (auth.uid(), 'BadWord!'); select pg_temp.u('a');
\echo == admin removes flagged comment: comment gone (0), author notified (1)
select moderation_review((select id from moderation_flags limit 1), 'remove');
select count(*) from comments where body like '%shit%';
reset role; select count(*) from notifications where user_id='00000000-0000-0000-0000-00000000000b' and body like 'An admin removed your comment%'; set role authenticated;
\echo == flag status now removed
select status from moderation_flags;
