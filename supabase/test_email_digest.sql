-- Behaviour tests for the weekly email digest (fix 027). Run against a scratch database after schema.sql.
-- A follows Ethics. B posts in Ethics and Research, schedules a room, posts a job. C (blocked by A) posts in Ethics.
-- D follows nothing and has turned the digest off. E is on hold. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha"}');
update profiles set status='active', consent_at = now();
update profiles set status='on_hold' where id = '00000000-0000-0000-0000-00000000000e';
update profiles set email_digest = false where id = '00000000-0000-0000-0000-00000000000d';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into topic_follows values ('00000000-0000-0000-0000-00000000000a','ethics');
insert into posts (author, body, topic) values
 ('00000000-0000-0000-0000-00000000000b','Ethics post by Ben about dual relationships in small towns','ethics'),
 ('00000000-0000-0000-0000-00000000000b','Research post by Ben','research'),
 ('00000000-0000-0000-0000-00000000000c','Ethics post by Chitra','ethics'),
 ('00000000-0000-0000-0000-00000000000e','Ethics post by Esha (on hold)','ethics');
insert into posts (author, body, topic, created_at) values ('00000000-0000-0000-0000-00000000000b','Old ethics post','ethics', now() - interval '9 days');
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000c');
insert into scheduled_rooms (host, title, starts_at) values ('00000000-0000-0000-0000-00000000000b','Peer supervision circle', now() + interval '2 days');
insert into scheduled_rooms (host, title, starts_at, is_private) values ('00000000-0000-0000-0000-00000000000b','Private room', now() + interval '2 days', true);
insert into job_posts (poster, title, organisation, workplace, description) values
 ('00000000-0000-0000-0000-00000000000b','Clinical Psychologist','Mind Clinic','remote','Full-time role in a small clinic, RCI registration needed.');

\echo == A digest: 1 post (Ben ethics post only), 1 room (public only), 0 events, 1 job, follows_topics true
select jsonb_array_length(c->'posts') posts, c->'posts'->0->>'author' author, c->'posts'->0->>'topic' topic,
       jsonb_array_length(c->'rooms') rooms, jsonb_array_length(c->'events') events, jsonb_array_length(c->'jobs') jobs, c->>'follows_topics' follows
  from (select digest_content('00000000-0000-0000-0000-00000000000a') c) s;

\echo == Wrong key gets nothing: 0 rows
select count(*) from claim_email_digests('wrong');

\echo == Claim with the right key: A, B, C get one (D turned it off, E on hold) -> 3 rows: a, b, c
select email, name, length(unsub_token) > 20 tok from claim_email_digests((select value from app_private where name='digest_key')) order by email;

\echo == Claim again the same week: 0 rows
select count(*) from claim_email_digests((select value from app_private where name='digest_key'));

\echo == Send to B failed, so B is handed out again: 1 row (b)
select digest_send_failed((select value from app_private where name='digest_key'), '00000000-0000-0000-0000-00000000000b');
select email from claim_email_digests((select value from app_private where name='digest_key'));

\echo == Unsubscribe link with a bad token: null. With A token: Asha, and A email_digest false
select digest_set_by_token('nope-nope-nope-nope-nope', false);
select digest_set_by_token((select unsub_token from email_digest_state where user_id = '00000000-0000-0000-0000-00000000000a'), false);
select email_digest from profiles where id = '00000000-0000-0000-0000-00000000000a';
\echo == Resubscribe: true
select digest_set_by_token((select unsub_token from email_digest_state where user_id = '00000000-0000-0000-0000-00000000000a'), true);
select email_digest from profiles where id = '00000000-0000-0000-0000-00000000000a';

set role authenticated;
\echo == Members cannot read the private state table or another member content: 2 errors
select * from email_digest_state;
select digest_content('00000000-0000-0000-0000-00000000000b');
\echo == A asks for a sample: 1 row with a@x.in. Second time right away: error (wait 10 minutes)
select pg_temp.u('a'); select email, jsonb_array_length(content->'posts') from my_digest_sample();
select email from my_digest_sample();
\echo == E (on hold) asks for a sample: error
select pg_temp.u('e'); select email from my_digest_sample();
\echo == Signed-out (anon) cannot ask for a sample: error
reset role; set role anon; select email from my_digest_sample();
reset role;
\echo == The tick says how many are still due this week: 0 (D is off, E on hold, A/B/C done)
select email_digest_tick();
