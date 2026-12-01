-- Behaviour tests for the sign-up help emails (fix 036). Run against a scratch database after schema.sql and 036.
-- A is an admin who finished. B never verified the code. C verified but set no password. D has a password but
-- no profile. E is like D but was active an hour ago. F never verified, 20 days ago. G is on the waiting list.
-- H came from LinkedIn and never finished the profile. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at, encrypted_password, created_at, updated_at) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}','{}', now(), 'pw', now() - interval '30 days', now()),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{}','{}', null, '', now() - interval '5 hours', now() - interval '5 hours'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{}','{}', now(), '', now() - interval '5 hours', now() - interval '5 hours'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dr Dev Nair"}','{}', now(), 'pw', now() - interval '5 hours', now() - interval '4 hours'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha"}','{}', now(), 'pw', now() - interval '5 hours', now() - interval '1 hour'),
 ('00000000-0000-0000-0000-00000000000f','f@x.in','{}','{}', null, '', now() - interval '20 days', now() - interval '20 days'),
 ('00000000-0000-0000-0000-000000000009','g@x.in','{"full_name":"Gita"}','{}', now(), 'pw', now() - interval '5 hours', now() - interval '5 hours'),
 ('00000000-0000-0000-0000-000000000008','h@x.in','{"full_name":"Hari"}','{"provider":"linkedin_oidc"}', now(), null, now() - interval '5 hours', now() - interval '5 hours');
update profiles set consent_at = now(), is_admin = true where id = '00000000-0000-0000-0000-00000000000a';
update profiles set consent_at = now(), status = 'waitlisted' where id = '00000000-0000-0000-0000-000000000009';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', x, false); $$;
create function pg_temp.k() returns text language sql as $$ select value from app_private where name = 'digest_key' $$;

\echo == steps: a null, b code, c password, d profile, e profile, f code, g null, h profile
select right(id::text, 1) as who, signup_stuck_step(id) from profiles order by created_at, id;
\echo == due now: b, c, d, h (not e: active an hour ago; not f: too old; not a, g: finished)
select right(d::text, 1) from signup_nudges_due() d order by 1;
\echo == wrong key claims nothing (0 rows)
select count(*) from claim_signup_nudges('nope', 10);
\echo == right key claims b, c, d, h with their steps and sent_count 1
select right(user_id::text, 1) as who, email, name, step, sent_count from claim_signup_nudges(pg_temp.k(), 10) order by 1;
select signup_nudge_done(pg_temp.k(), id, true) from profiles;
\echo == nobody due straight after (0 rows)
select count(*) from signup_nudges_due();
\echo == sending to c failed: c is due again with count back to 0
select signup_nudge_done(pg_temp.k(), '00000000-0000-0000-0000-00000000000c', false);
select right(d::text, 1) from signup_nudges_due() d;
select sent_count, first_sent_at is null as reset from signup_nudges where user_id = '00000000-0000-0000-0000-00000000000c';
\echo == 4 days later: follow-ups due for b, d, h (and the first for c)
update signup_nudges set last_sent_at = now() - interval '4 days';
select right(user_id::text, 1), sent_count from claim_signup_nudges(pg_temp.k(), 10) order by 1;
\echo == 4 more days: only c is due (its follow-up); b, d, h had their 2
update signup_nudges set last_sent_at = now() - interval '4 days', sending_at = null;
select right(d::text, 1) from signup_nudges_due() d;

select token as tb from signup_nudges where user_id = '00000000-0000-0000-0000-00000000000b' \gset
select token as tc from signup_nudges where user_id = '00000000-0000-0000-0000-00000000000c' \gset
\echo == anon help page: info for b (masked email, step code)
set role anon;
select signup_help_info(:'tb');
\echo == bad token gives null; anon cannot read the table (error)
select signup_help_info('short');
select * from signup_nudges;
\echo == b answers "no_code" with a note: true; the admin gets one notification
select signup_help_answer(:'tb', 'no_code', 'Nothing in spam either');
select signup_help_answer(:'tb', null, 'Tried twice');
reset role;
select count(*) as admin_notifications from notifications where user_id = '00000000-0000-0000-0000-00000000000a';
\echo == c opts out: c no longer due
set role anon;
select signup_help_optout(:'tc', true);
reset role;
select count(*) from signup_nudges_due();

\echo == admin list as A: b c d e f h, b shows its answer
set role authenticated;
select pg_temp.u('00000000-0000-0000-0000-00000000000a');
select right(user_id::text, 1) as who, step, sent_count, opted_out, reason, note, next_auto_at is not null as auto_left from admin_stuck_signups() order by 1;
\echo == admin sends to f (old sign-up): 1 row; again straight away: error (10 minutes)
select right(user_id::text, 1), step, sent_count from admin_claim_signup_nudge('00000000-0000-0000-0000-00000000000f');
select signup_nudge_done('', '00000000-0000-0000-0000-00000000000f', true);
select * from admin_claim_signup_nudge('00000000-0000-0000-0000-00000000000f');
\echo == admin to c (opted out): error; to g (finished): error
select * from admin_claim_signup_nudge('00000000-0000-0000-0000-00000000000c');
select * from admin_claim_signup_nudge('00000000-0000-0000-0000-000000000009');
\echo == non-admin D: list and send both error
select pg_temp.u('00000000-0000-0000-0000-00000000000d');
select count(*) from admin_stuck_signups();
select * from admin_claim_signup_nudge('00000000-0000-0000-0000-00000000000f');
\echo == anon deletes the details of f: true, and f is gone from auth.users and profiles
reset role;
select token as tf from signup_nudges where user_id = '00000000-0000-0000-0000-00000000000f' \gset
set role anon;
select signup_help_delete(:'tf');
reset role;
select count(*) as f_left from auth.users where id = '00000000-0000-0000-0000-00000000000f';
select count(*) as f_profile from profiles where id = '00000000-0000-0000-0000-00000000000f';
\echo == finished member cannot be deleted via a token (false)
insert into signup_nudges (user_id) values ('00000000-0000-0000-0000-00000000000a');
select signup_help_delete((select token from signup_nudges where user_id = '00000000-0000-0000-0000-00000000000a'));
\echo == tick outside 9 AM to 9 PM IST returns 0, inside returns the due count (no pg_net here)
select signup_nudge_tick();
