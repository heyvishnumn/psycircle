-- Fix pack 040: one-off data change. Display name of @meetvishnumn becomes "Mr. V".
-- The app shows names as "<salutation> <full_name>", so this sets salutation = 'Mr.' and full_name = 'V'.
-- Username, team title and verified tick are unchanged. Not part of schema.sql (data only).
-- Safe to run more than once. Supabase: SQL Editor -> New query -> paste -> Run.

update profiles set salutation = 'Mr.', full_name = 'V' where username = 'meetvishnumn';
update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"full_name":"Mr. V","name":"Mr. V"}'::jsonb
 where id = (select id from profiles where username = 'meetvishnumn');
select username, salutation, full_name from profiles where username = 'meetvishnumn';
