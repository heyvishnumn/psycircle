-- Behaviour tests for search (fix 022). Run against a scratch database after schema.sql.
-- A searches. A blocked B, C blocked A, D is on hold, E has not finished sign-up, F is a normal member.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha Rao"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Asha Blocked"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Asha Blocker"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Asha Held"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Asha Unconsented"}'),
 ('00000000-0000-0000-0000-00000000000f','f@x.in','{"full_name":"Farah Asha Khan"}');
update profiles set status='active', consent_at=now();
update profiles set status='on_hold' where id='00000000-0000-0000-0000-00000000000d';
update profiles set consent_at=null where id='00000000-0000-0000-0000-00000000000e';
update profiles set role='registered', city='Kochi', specialisations='{CBT,Trauma}', organisation='Hidden Hospital', hide_organisation=true where id='00000000-0000-0000-0000-00000000000f';
insert into mentor_offers (user_id, topics) values ('00000000-0000-0000-0000-00000000000f', '{Thesis writing}');
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b'),
                          ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000a');
insert into profile_phones (user_id, phone) values ('00000000-0000-0000-0000-00000000000f', '9876543210');
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
set role authenticated;
select pg_temp.u('a');
\echo == A searches "asha": expect only "Farah Asha Khan" (not self, blocked, blocker, held, unconsented)
select string_agg(full_name, ', ') from search_people('asha');
\echo == by city "koch", speciality "cbt", mentor topic "thesis": expect Farah x3
select string_agg(full_name, ', ') from search_people('koch') union all select string_agg(full_name, ', ') from search_people('cbt') union all select string_agg(full_name, ', ') from search_people('thesis');
\echo == hidden organisation "hospital": expect empty
select coalesce(string_agg(full_name, ', '), '(none)') from search_people('hospital');
\echo == phone number "98765": expect empty
select coalesce(string_agg(full_name, ', '), '(none)') from search_people('98765');
\echo == wildcards "%" and "_" match literally: expect empty, empty
select coalesce(string_agg(full_name, ', '), '(none)') from search_people('%') union all select coalesce(string_agg(full_name, ', '), '(none)') from search_people('_');
\echo == blank query: expect empty
select coalesce(string_agg(full_name, ', '), '(none)') from search_people('   ');
\echo == B (blocked by A) searches "rao": expect empty
select pg_temp.u('b'); select coalesce(string_agg(full_name, ', '), '(none)') from search_people('rao');
\echo == F searches "rao": expect Asha Rao
select pg_temp.u('f'); select string_agg(full_name, ', ') from search_people('rao');
reset role;
\echo == anon cannot call it: expect permission denied
set role anon; select search_people('asha'); reset role;
