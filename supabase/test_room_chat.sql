-- Behaviour tests for in-room chat (fix 013). Run against a scratch database after schema.sql.
\set ON_ERROR_STOP 0
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Ben"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Dev"}');
update profiles set status='active';
create function pg_temp.u(x text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000'||x, false); $$;
insert into rooms (id, host, title, is_private) values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-00000000000a','Pub',false),('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-00000000000a','Priv',true);
insert into room_participants (room_id,user_id,role) values ('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-00000000000a','host'),('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-00000000000b','listener'),('11111111-1111-1111-1111-111111111111','00000000-0000-0000-0000-00000000000d','listener'),('22222222-2222-2222-2222-222222222222','00000000-0000-0000-0000-00000000000a','host');
insert into blocks values ('00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-00000000000b');
set role authenticated;
\echo == listener B can send in public room (ok)
select pg_temp.u('b'); insert into room_messages (room_id,sender,body) values ('11111111-1111-1111-1111-111111111111',auth.uid(),'hi from B');
\echo == C not in room cannot send (expect error)
select pg_temp.u('c'); insert into room_messages (room_id,sender,body) values ('11111111-1111-1111-1111-111111111111',auth.uid(),'sneak');
\echo == C not in room sees 0
select count(*) from room_messages;
\echo == C cannot post into private room (expect error)
insert into room_messages (room_id,sender,body) values ('22222222-2222-2222-2222-222222222222',auth.uid(),'x');
\echo == A host sends in private room, B cannot read it (expect 0)
select pg_temp.u('a'); insert into room_messages (room_id,sender,body) values ('22222222-2222-2222-2222-222222222222',auth.uid(),'private hello');
select pg_temp.u('b'); select count(*) from room_messages where room_id='22222222-2222-2222-2222-222222222222';
\echo == D blocked B: D sees 0 of B messages, B sees 0 of D
select pg_temp.u('d'); insert into room_messages (room_id,sender,body) values ('11111111-1111-1111-1111-111111111111',auth.uid(),'from D');
select count(*) from room_messages where sender='00000000-0000-0000-0000-00000000000b';
select pg_temp.u('b'); select count(*) from room_messages where sender='00000000-0000-0000-0000-00000000000d';
\echo == A host sees both (2)
select pg_temp.u('a'); select count(*) from room_messages where room_id='11111111-1111-1111-1111-111111111111';
\echo == B cannot delete D msg (0 rows), host can (1 row)
select pg_temp.u('b'); delete from room_messages where sender='00000000-0000-0000-0000-00000000000d';
select pg_temp.u('a'); with d as (delete from room_messages where sender='00000000-0000-0000-0000-00000000000d' returning 1) select count(*) from d;
\echo == B cannot edit own message (expect error)
select pg_temp.u('b'); update room_messages set body='edited';
\echo == 501 chars rejected (expect error)
insert into room_messages (room_id,sender,body) values ('11111111-1111-1111-1111-111111111111',auth.uid(),repeat('x',501));
\echo == host ends room: chat wiped; sending now fails
select pg_temp.u('a'); update rooms set live=false where id='11111111-1111-1111-1111-111111111111';
reset role; select count(*) as left_after_end from room_messages where room_id='11111111-1111-1111-1111-111111111111'; set role authenticated;
select pg_temp.u('b'); insert into room_messages (room_id,sender,body) values ('11111111-1111-1111-1111-111111111111',auth.uid(),'late');
