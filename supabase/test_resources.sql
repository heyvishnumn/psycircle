-- Behaviour tests for the resource library (fix 016). Run against a scratch database after schema.sql.
-- A shares links, B is blocked by A, C/D/E are long-time members who report. Each line says what it should print.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha"}'),
 ('00000000-0000-0000-0000-00000000000f','f@x.in','{"full_name":"Farah"}');
update profiles set status='active';
update profiles set created_at = now() - interval '8 days' where id::text ~ '[cde]$';
update profiles set is_admin = true where id = '00000000-0000-0000-0000-00000000000f';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
set role authenticated;

select pg_temp.u('a');
\echo == A shares two links: expect INSERT 0 1 twice
insert into resources (id, author, title, url, kind, topics) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'CBT worksheet pack', 'https://example.org/cbt/', 'tool', '{clinical}');
insert into resources (id, author, title, url, description, kind, topics) values ('aaaaaaaa-0000-0000-0000-000000000002', auth.uid(), 'Ethics reading list', 'https://example.org/ethics', '  Ten papers  ', 'reading_list', '{ethics,research,ethics}');
\echo == same link again (www + no slash): expect duplicate key error
insert into resources (author, title, url) values (auth.uid(), 'Again', 'http://www.example.org/cbt');
\echo == bad link and unknown topic: expect two errors
insert into resources (author, title, url) values (auth.uid(), 'Bad', 'javascript:alert(1)');
insert into resources (author, title, url, topics) values (auth.uid(), 'Bad topic', 'https://x.org', '{nope}');
\echo == sharing as someone else: expect RLS error
insert into resources (author, title, url) values ('00000000-0000-0000-0000-00000000000c', 'Fake', 'https://y.org');
\echo == topics de-duplicated and description trimmed: expect {ethics,research} | Ten papers
select topics, description from resources where id = 'aaaaaaaa-0000-0000-0000-000000000002';

select pg_temp.u('b');
insert into resources (id, author, title, url) values ('bbbbbbbb-0000-0000-0000-000000000001', auth.uid(), 'B tool', 'https://b.org');
insert into resource_votes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
reset role; insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b'); set role authenticated;
\echo == B (blocked by A) sees: expect only "B tool"
select string_agg(title, ', ' order by title) from resources;
\echo == B cannot save or mark A link helpful: expect two RLS errors
insert into resource_saves values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
insert into resource_votes values ('aaaaaaaa-0000-0000-0000-000000000002', auth.uid());
select pg_temp.u('a');
\echo == A sees: expect CBT, Ethics (not B tool); helpful marks on CBT: expect 0 (B mark hidden)
select string_agg(title, ', ' order by title) from resources;
select count(*) from resource_votes where resource_id = 'aaaaaaaa-0000-0000-0000-000000000001';

select pg_temp.u('c');
insert into resource_votes values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
insert into resource_saves values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid());
\echo == C sees own save: expect 1; D sees C saves: expect 0
select count(*) from resource_saves;
select pg_temp.u('d'); select count(*) from resource_saves;
\echo == C tries to delete A link: expect DELETE 0, and hide it: expect UPDATE 0
select pg_temp.u('c');
delete from resources where id = 'aaaaaaaa-0000-0000-0000-000000000001';
update resources set hidden = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
\echo == A cannot report own link: expect RLS error
select pg_temp.u('a');
insert into resource_reports (resource_id, reporter, reason) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Broken link');
\echo == C, D, E report the CBT link (C twice -> duplicate error)
select pg_temp.u('c'); insert into resource_reports (resource_id, reporter, reason) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Broken link');
insert into resource_reports (resource_id, reporter, reason) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Spam');
select pg_temp.u('d'); insert into resource_reports (resource_id, reporter, reason) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Broken link');
\echo == after 2 reports C still sees it: expect 1
select pg_temp.u('c'); select count(*) from resources where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.u('e'); insert into resource_reports (resource_id, reporter, reason) values ('aaaaaaaa-0000-0000-0000-000000000001', auth.uid(), 'Spam');
\echo == after 3 reports C no longer sees it: expect 0; A (sharer) still does: expect 1 true
select pg_temp.u('c'); select count(*) from resources where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select pg_temp.u('a'); select count(*), bool_and(hidden) from resources where id = 'aaaaaaaa-0000-0000-0000-000000000001';
\echo == A got a notification: expect 1
select count(*) from notifications where user_id = auth.uid() and body like '%was hidden%';
\echo == admin F sees all 3 reports and restores the link: expect 3, UPDATE 1
select pg_temp.u('f'); select count(*) from resource_reports;
update resources set hidden = false where id = 'aaaaaaaa-0000-0000-0000-000000000001';
\echo == admin deletes B tool: expect DELETE 1
delete from resources where id = 'bbbbbbbb-0000-0000-0000-000000000001';
\echo == A deletes own Ethics list: expect DELETE 1
select pg_temp.u('a'); delete from resources where id = 'aaaaaaaa-0000-0000-0000-000000000002';
