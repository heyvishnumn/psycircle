-- Fix pack 008: how members deliver sessions (online, in-person, ...). Safe to run more than once. Also appended to schema.sql.
alter table profiles add column if not exists session_modes text[] not null default '{}';
