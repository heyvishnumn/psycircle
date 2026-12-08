-- PsyHuddle MVP database schema (Supabase / Postgres)
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

create extension if not exists "pgcrypto";

-- ---------- Types ----------
do $$ begin
  create type member_role as enum ('registered', 'unregistered', 'researcher', 'student');
exception when duplicate_object then null; end $$;
do $$ begin
  create type account_status as enum ('active', 'on_hold', 'suspended');
exception when duplicate_object then null; end $$;

-- ---------- Profiles ----------
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null,
  username_changed_at timestamptz,
  salutation text,
  full_name text not null default '',
  headline text,
  bio text,
  role member_role not null default 'student',
  organisation text,
  hide_organisation boolean not null default false,
  country text default 'India',
  city text,
  avatar_url text,
  experience_years int default 0,
  experience_months int default 0,
  licence_number text,
  licence_body text,            -- e.g. RCI; null + not_registered = true means "Not registered with any body"
  not_registered boolean not null default false,
  specialisations text[] default '{}',
  languages text[] default '{}',
  accepts_referrals boolean not null default true,
  linkedin_id text unique,
  signup_method text default 'email',
  consent_at timestamptz,
  consent_marketing boolean not null default false,
  email_notifications boolean not null default true,
  is_admin boolean not null default false,
  status account_status not null default 'active',
  hold_reason text,
  created_at timestamptz not null default now()
);

create table if not exists work_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  title text not null,
  organisation text,
  start_date date,
  end_date date,
  created_at timestamptz not null default now()
);

-- ---------- Connections & blocks ----------
create table if not exists connections (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references profiles on delete cascade,
  addressee uuid not null references profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  note text,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (requester, addressee),
  check (requester <> addressee)
);

create table if not exists blocks (
  blocker uuid not null references profiles on delete cascade,
  blocked uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);

create or replace function are_connected(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from connections
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  ) and not exists (
    select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a)
  );
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;

create or replace function is_active() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select status = 'active' from profiles where id = auth.uid()), false);
$$;

-- ---------- Messaging (1:1 and groups) ----------
create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  is_group boolean not null default false,
  title text,
  created_by uuid references profiles on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);

create table if not exists conversation_members (
  conversation_id uuid not null references conversations on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  is_admin boolean not null default false,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations on delete cascade,
  sender uuid not null references profiles on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists messages_conv_idx on messages (conversation_id, created_at);

create or replace function is_member(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = conv and user_id = auth.uid());
$$;

-- Members can post in groups they belong to; 1:1 chats need a current connection and no block.
create or replace function can_send(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_member(conv) and (
    (select is_group from conversations where id = conv)
    or exists (select 1 from conversation_members m where m.conversation_id = conv and m.user_id <> auth.uid() and are_connected(auth.uid(), m.user_id))
  );
$$;

-- Start (or reuse) a 1:1 chat. Only allowed between connections.
create or replace function start_direct_chat(other uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  if not are_connected(auth.uid(), other) then
    raise exception 'You can only message your connections';
  end if;
  select c.id into conv from conversations c
    join conversation_members m1 on m1.conversation_id = c.id and m1.user_id = auth.uid()
    join conversation_members m2 on m2.conversation_id = c.id and m2.user_id = other
    where not c.is_group limit 1;
  if conv is null then
    insert into conversations (is_group, created_by) values (false, auth.uid()) returning id into conv;
    insert into conversation_members (conversation_id, user_id) values (conv, auth.uid()), (conv, other);
  end if;
  return conv;
end $$;

-- Create a group (3-50 people, all must be your connections).
create or replace function create_group_chat(group_title text, members uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare conv uuid; m uuid;
begin
  if array_length(members, 1) is null or array_length(members, 1) < 2 or array_length(members, 1) > 49 then
    raise exception 'A group needs 3 to 50 people including you';
  end if;
  foreach m in array members loop
    if not are_connected(auth.uid(), m) then raise exception 'Everyone in a group must be your connection'; end if;
  end loop;
  insert into conversations (is_group, title, created_by) values (true, group_title, auth.uid()) returning id into conv;
  insert into conversation_members (conversation_id, user_id, is_admin) values (conv, auth.uid(), true);
  insert into conversation_members (conversation_id, user_id) select conv, unnest(members);
  return conv;
end $$;

create or replace function touch_conversation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end $$;
drop trigger if exists messages_touch on messages;
create trigger messages_touch after insert on messages for each row execute function touch_conversation();

-- ---------- Feed ----------
create table if not exists topics (
  slug text primary key,
  name text not null
);
insert into topics (slug, name) values
  ('clinical','Clinical practice'), ('research','Research'), ('ethics','Ethics'),
  ('child','Child & adolescent'), ('neuro','Neuropsychology'), ('org','Organisational'),
  ('students','Students & training'), ('events','Events & workshops'), ('jobs','Jobs'), ('general','General')
on conflict do nothing;

create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references profiles on delete cascade,
  body text not null check (length(body) between 1 and 5000),
  topic text references topics(slug) default 'general',
  created_at timestamptz not null default now()
);
create index if not exists posts_created_idx on posts (created_at desc);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  author uuid not null references profiles on delete cascade,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table if not exists post_likes (
  post_id uuid not null references posts on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  primary key (post_id, user_id)
);

-- ---------- Referrals ----------
create table if not exists referrals (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references profiles on delete cascade,
  recipient uuid not null references profiles on delete cascade,
  client_age_group text,
  concern text not null,
  urgency text not null default 'routine' check (urgency in ('routine','soon','urgent')),
  mode text default 'either' check (mode in ('in_person','online','either')),
  language text,
  city text,
  notes text,
  status text not null default 'sent' check (status in ('sent','accepted','declined','completed')),
  response_note text,
  created_at timestamptz not null default now(),
  responded_at timestamptz
);

-- Only registered psychologists can receive; researchers and students cannot send or receive.
create or replace function check_referral() returns trigger
language plpgsql security definer set search_path = public as $$
declare s member_role; r member_role; ok boolean;
begin
  select role into s from profiles where id = new.sender;
  select role, accepts_referrals into r, ok from profiles where id = new.recipient;
  if s in ('researcher','student') then raise exception 'Researchers and students cannot send referrals'; end if;
  if r <> 'registered' then raise exception 'Only registered psychologists can receive referrals'; end if;
  if not ok then raise exception 'This member is not accepting referrals right now'; end if;
  if exists (select 1 from blocks where (blocker = new.sender and blocked = new.recipient) or (blocker = new.recipient and blocked = new.sender)) then
    raise exception 'Not allowed';
  end if;
  return new;
end $$;
drop trigger if exists referrals_check on referrals;
create trigger referrals_check before insert on referrals for each row execute function check_referral();

-- ---------- Reports, holds, appeals ----------
create table if not exists reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references profiles on delete cascade,
  reported uuid not null references profiles on delete cascade,
  reason text not null,
  description text not null check (length(description) >= 10),
  post_id uuid references posts on delete set null,
  status text not null default 'open' check (status in ('open','upheld','dismissed')),
  created_at timestamptz not null default now(),
  unique (reporter, reported),
  check (reporter <> reported)
);

create table if not exists appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references profiles on delete cascade,  -- one appeal per hold
  message text not null,
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  decided_by uuid references profiles,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3 open reports from different members who joined 7+ days ago => account on hold.
create or replace function apply_report_hold() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(distinct r.reporter) into n from reports r
    join profiles p on p.id = r.reporter
    where r.reported = new.reported and r.status = 'open' and p.created_at <= now() - interval '7 days';
  if n >= 3 then
    perform set_config('psy.system', 'on', true);
    update profiles set status = 'on_hold', hold_reason = 'Reported by 3 or more members' where id = new.reported and status = 'active';
    insert into notifications (user_id, kind, body, link)
      values (new.reported, 'hold', 'Your account is on hold after several reports. You can see the reasons and appeal once.', '/hold');
  end if;
  return new;
end $$;
drop trigger if exists reports_hold on reports;
create trigger reports_hold after insert on reports for each row execute function apply_report_hold();

-- ---------- Notifications ----------
create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  kind text not null,
  body text not null,
  link text,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);

create or replace function notify_connection() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if tg_op = 'INSERT' then
    select full_name into nm from profiles where id = new.requester;
    insert into notifications (user_id, kind, body, link) values (new.addressee, 'connection', nm || ' wants to connect', '/network');
  elsif new.status = 'accepted' and old.status <> 'accepted' then
    select full_name into nm from profiles where id = new.addressee;
    insert into notifications (user_id, kind, body, link) values (new.requester, 'connection', nm || ' accepted your request', '/u/' || (select username from profiles where id = new.addressee));
  end if;
  return new;
end $$;
drop trigger if exists connections_notify on connections;
create trigger connections_notify after insert or update on connections for each row execute function notify_connection();

create or replace function notify_referral() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if tg_op = 'INSERT' then
    select full_name into nm from profiles where id = new.sender;
    insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', 'New referral from ' || nm, '/referrals');
  elsif new.status <> old.status then
    select full_name into nm from profiles where id = new.recipient;
    insert into notifications (user_id, kind, body, link) values (new.sender, 'referral', nm || ' ' || new.status || ' your referral', '/referrals');
  end if;
  return new;
end $$;
drop trigger if exists referrals_notify on referrals;
create trigger referrals_notify after insert or update on referrals for each row execute function notify_referral();

create or replace function notify_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid; nm text;
begin
  select author into a from posts where id = new.post_id;
  if a <> new.author then
    select full_name into nm from profiles where id = new.author;
    insert into notifications (user_id, kind, body, link) values (a, 'comment', nm || ' commented on your post', '/feed#' || new.post_id);
  end if;
  return new;
end $$;
drop trigger if exists comments_notify on comments;
create trigger comments_notify after insert on comments for each row execute function notify_comment();

-- ---------- Voice rooms ----------
create table if not exists rooms (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references profiles on delete cascade,
  title text not null,
  topic text references topics(slug) default 'general',
  is_private boolean not null default false,
  invite_code text not null default encode(gen_random_bytes(6), 'hex'),
  live boolean not null default true,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists room_participants (
  room_id uuid not null references rooms on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  role text not null default 'listener' check (role in ('host','moderator','speaker','listener')),
  hand_raised boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists room_invites (
  room_id uuid not null references rooms on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  primary key (room_id, user_id)
);

create or replace function notify_room_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare t text; nm text;
begin
  select r.title, p.full_name into t, nm from rooms r join profiles p on p.id = r.host where r.id = new.room_id;
  insert into notifications (user_id, kind, body, link) values (new.user_id, 'room', nm || ' invited you to the voice room "' || t || '"', '/rooms/' || new.room_id);
  return new;
end $$;
drop trigger if exists room_invites_notify on room_invites;
create trigger room_invites_notify after insert on room_invites for each row execute function notify_room_invite();

-- ---------- Invites ----------
create table if not exists invites (
  code text primary key default encode(gen_random_bytes(5), 'hex'),
  inviter uuid not null references profiles on delete cascade,
  uses int not null default 0,
  created_at timestamptz not null default now()
);

-- ---------- Username rule: change once per 14 days ----------
create or replace function check_username_change() returns trigger
language plpgsql as $$
begin
  if new.username is distinct from old.username then
    if new.username !~ '^[a-z0-9_.]{3,30}$' then
      raise exception 'Usernames use 3-30 lowercase letters, numbers, dots or underscores';
    end if;
    if old.username_changed_at is not null and old.username_changed_at > now() - interval '14 days' then
      raise exception 'You can change your username once every 14 days';
    end if;
    new.username_changed_at := now();
  end if;
  -- members cannot make themselves admin or lift their own hold
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    new.is_admin := old.is_admin;
    new.status := old.status;
    new.hold_reason := old.hold_reason;
  end if;
  return new;
end $$;
drop trigger if exists profiles_username on profiles;
create trigger profiles_username before update on profiles for each row execute function check_username_change();

-- ---------- Create a profile automatically on sign-up ----------
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text; candidate text; i int := 0;
begin
  base := lower(regexp_replace(coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)), '[^a-zA-Z0-9]', '', 'g'));
  if length(base) < 3 then base := 'member'; end if;
  base := left(base, 20);
  candidate := base;
  while exists (select 1 from profiles where username = candidate) loop
    i := i + 1; candidate := base || i::text;
  end loop;
  insert into profiles (id, username, full_name, avatar_url, linkedin_id, signup_method)
  values (new.id, candidate,
          coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
          new.raw_user_meta_data->>'picture',
          case when new.raw_app_meta_data->>'provider' = 'linkedin_oidc' then new.raw_user_meta_data->>'sub' end,
          coalesce(new.raw_app_meta_data->>'provider', 'email'));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

create or replace function is_room_mod(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_participants where room_id = rid and user_id = auth.uid() and role in ('host','moderator'));
$$;
create or replace function room_role_allowed(rid uuid, r text) returns boolean
language sql stable security definer set search_path = public as $$
  select case r
    when 'host' then exists (select 1 from rooms where id = rid and host = auth.uid())
    when 'speaker' then exists (select 1 from rooms where id = rid and is_private)
    when 'listener' then true
    else false end;
$$;
-- Listeners can only raise/lower their own hand; only hosts/moderators change roles.
create or replace function guard_room_role() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role is distinct from old.role then
    if not is_room_mod(old.room_id) then raise exception 'Only the host or a moderator can change roles'; end if;
    if new.role in ('host','moderator') and not exists (select 1 from rooms where id = old.room_id and host = auth.uid()) then
      raise exception 'Only the host can appoint moderators';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists room_participants_guard on room_participants;
create trigger room_participants_guard before update on room_participants for each row execute function guard_room_role();

-- ---------- Row level security ----------
alter table profiles enable row level security;
alter table work_history enable row level security;
alter table connections enable row level security;
alter table blocks enable row level security;
alter table conversations enable row level security;
alter table conversation_members enable row level security;
alter table messages enable row level security;
alter table topics enable row level security;
alter table posts enable row level security;
alter table comments enable row level security;
alter table post_likes enable row level security;
alter table referrals enable row level security;
alter table reports enable row level security;
alter table appeals enable row level security;
alter table notifications enable row level security;
alter table rooms enable row level security;
alter table room_participants enable row level security;
alter table room_invites enable row level security;
alter table invites enable row level security;

-- helper to drop+create policies idempotently
create or replace function _pol(t text, n text, body text) returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on %I', n, t);
  execute format('create policy %I on %I %s', n, t, body);
end $$;

select _pol('profiles','read','for select to authenticated using (true)');
select _pol('profiles','update own','for update to authenticated using (id = auth.uid() or is_admin())');
select _pol('profiles','delete own','for delete to authenticated using (id = auth.uid())');

select _pol('work_history','read','for select to authenticated using (true)');
select _pol('work_history','write own','for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())');

select _pol('connections','read own','for select to authenticated using (auth.uid() in (requester, addressee) or is_admin())');
select _pol('connections','request','for insert to authenticated with check (requester = auth.uid() and is_active() and not exists (select 1 from blocks b where (b.blocker = addressee and b.blocked = auth.uid()) or (b.blocker = auth.uid() and b.blocked = addressee)))');
select _pol('connections','respond','for update to authenticated using (addressee = auth.uid() or requester = auth.uid())');
select _pol('connections','remove','for delete to authenticated using (auth.uid() in (requester, addressee))');

select _pol('blocks','read own','for select to authenticated using (blocker = auth.uid())');
select _pol('blocks','write own','for all to authenticated using (blocker = auth.uid()) with check (blocker = auth.uid())');

select _pol('conversations','read member','for select to authenticated using (is_member(id))');
select _pol('conversations','rename','for update to authenticated using (is_member(id))');
select _pol('conversation_members','read','for select to authenticated using (is_member(conversation_id))');
select _pol('conversation_members','update own','for update to authenticated using (user_id = auth.uid())');
select _pol('conversation_members','leave','for delete to authenticated using (user_id = auth.uid())');
select _pol('messages','read','for select to authenticated using (is_member(conversation_id))');
select _pol('messages','send','for insert to authenticated with check (sender = auth.uid() and is_active() and can_send(conversation_id))');

select _pol('topics','read','for select to authenticated using (true)');

select _pol('posts','read','for select to authenticated using (not exists (select 1 from blocks b where (b.blocker = auth.uid() and b.blocked = author) or (b.blocker = author and b.blocked = auth.uid())))');
select _pol('posts','create','for insert to authenticated with check (author = auth.uid() and is_active())');
select _pol('posts','edit own','for update to authenticated using (author = auth.uid())');
select _pol('posts','delete','for delete to authenticated using (author = auth.uid() or is_admin())');
select _pol('comments','read','for select to authenticated using (true)');
select _pol('comments','create','for insert to authenticated with check (author = auth.uid() and is_active())');
select _pol('comments','delete','for delete to authenticated using (author = auth.uid() or is_admin())');
select _pol('post_likes','read','for select to authenticated using (true)');
select _pol('post_likes','write own','for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())');

select _pol('referrals','read own','for select to authenticated using (auth.uid() in (sender, recipient))');
select _pol('referrals','send','for insert to authenticated with check (sender = auth.uid() and is_active())');
select _pol('referrals','respond','for update to authenticated using (recipient = auth.uid() or sender = auth.uid())');

select _pol('reports','create','for insert to authenticated with check (reporter = auth.uid())');
select _pol('reports','read','for select to authenticated using (reporter = auth.uid() or reported = auth.uid() or is_admin())');
select _pol('reports','admin','for update to authenticated using (is_admin())');
select _pol('appeals','create own','for insert to authenticated with check (user_id = auth.uid())');
select _pol('appeals','read','for select to authenticated using (user_id = auth.uid() or is_admin())');
select _pol('appeals','admin','for update to authenticated using (is_admin())');

select _pol('notifications','read own','for select to authenticated using (user_id = auth.uid())');
select _pol('notifications','update own','for update to authenticated using (user_id = auth.uid())');
select _pol('notifications','delete own','for delete to authenticated using (user_id = auth.uid())');

select _pol('rooms','create','for insert to authenticated with check (host = auth.uid() and is_active())');
select _pol('rooms','host update','for update to authenticated using (host = auth.uid() or is_admin())');
select _pol('room_participants','read','for select to authenticated using (true)');
select _pol('room_participants','join self','for insert to authenticated with check (user_id = auth.uid() and is_active() and room_role_allowed(room_id, role))');
select _pol('room_participants','update','for update to authenticated using (user_id = auth.uid() or is_room_mod(room_participants.room_id))');

select _pol('invites','read','for select to authenticated using (true)');
select _pol('invites','create own','for insert to authenticated with check (inviter = auth.uid())');

-- Private room join by link: anyone with the code may join.
create or replace function join_room_by_code(code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  select id into rid from rooms where invite_code = code and live;
  if rid is null then raise exception 'This room link is not valid or the room has ended'; end if;
  insert into room_invites (room_id, user_id) values (rid, auth.uid()) on conflict do nothing;
  return rid;
end $$;

-- Data download: everything about the current member as JSON.
create or replace function export_my_data() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'exported_at', now()
  );
$$;

-- Account deletion: removes the auth user, which cascades to everything.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- Realtime for chat, notifications, rooms
do $$ begin
  alter publication supabase_realtime add table messages, notifications, room_participants, rooms;
exception when others then null; end $$;

-- Storage bucket for profile photos
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict do nothing;
do $$ begin
  create policy "avatar upload own" on storage.objects for insert to authenticated
    with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
  create policy "avatar update own" on storage.objects for update to authenticated
    using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;

-- ---------- Room visibility (helpers avoid policy loops) ----------
create or replace function is_room_host(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms where id = rid and host = auth.uid());
$$;
create or replace function can_see_room(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from rooms r where r.id = rid and (not r.is_private or r.host = auth.uid()))
      or exists (select 1 from room_invites where room_id = rid and user_id = auth.uid())
      or exists (select 1 from room_participants where room_id = rid and user_id = auth.uid());
$$;
grant execute on function is_room_host(uuid), can_see_room(uuid) to authenticated;

drop policy if exists "read" on rooms;
create policy "read" on rooms for select to authenticated using (not is_private or host = auth.uid() or can_see_room(id));
drop policy if exists "read" on room_invites;
create policy "read" on room_invites for select to authenticated using (user_id = auth.uid() or is_room_host(room_id));
drop policy if exists "host invites" on room_invites;
create policy "host invites" on room_invites for insert to authenticated with check (is_room_host(room_id));
drop policy if exists "leave" on room_participants;
create policy "leave" on room_participants for delete to authenticated using (user_id = auth.uid() or is_room_host(room_id));

-- ---------- API access ----------
-- Newer Supabase projects may not expose new tables automatically, so grant explicitly.
-- Row level security above still decides which rows each member can see or change.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
revoke execute on function _pol(text, text, text) from authenticated, public;

-- ---------- Fix pack 002 (bug sweep) ----------

-- 1. Only allow members to change the columns the app actually edits.
--    (Stops e.g. moving your chat membership into another chat, or turning a 1:1 chat into a "group" to dodge blocks.)
revoke update on conversation_members from authenticated;
grant update (last_read_at) on conversation_members to authenticated;
revoke update on conversations from authenticated;
grant update (title) on conversations to authenticated;
revoke update on room_participants from authenticated;
grant update (role, hand_raised) on room_participants to authenticated;
revoke update on rooms from authenticated;
grant update (title, live, ended_at) on rooms to authenticated;
revoke update on posts from authenticated;
grant update (body, topic) on posts to authenticated;
revoke update on referrals from authenticated;
grant update (status, response_note, responded_at) on referrals to authenticated;
revoke update on connections from authenticated;
grant update (status, responded_at) on connections to authenticated;
revoke update on invites from authenticated;

-- 2. Connections: new requests must start as "pending", only the person asked can accept/decline,
--    and only one connection row per pair of people.
drop policy if exists "request" on connections;
create policy "request" on connections for insert to authenticated with check (
  requester = auth.uid() and status = 'pending' and is_active()
  and not exists (select 1 from blocks b where (b.blocker = addressee and b.blocked = auth.uid()) or (b.blocker = auth.uid() and b.blocked = addressee)));
drop policy if exists "respond" on connections;
create policy "respond" on connections for update to authenticated using (addressee = auth.uid());
create unique index if not exists connections_pair_idx on connections (least(requester, addressee), greatest(requester, addressee));

-- 3. Referrals: only the recipient can accept/decline/complete.
drop policy if exists "respond" on referrals;
create policy "respond" on referrals for update to authenticated using (recipient = auth.uid());

-- 4. Appeals must start as pending.
drop policy if exists "create own" on appeals;
create policy "create own" on appeals for insert to authenticated with check (user_id = auth.uid() and status = 'pending');

-- 5. Reports stay anonymous: the reported member can no longer read who reported them,
--    only the reasons (through my_report_reasons()).
drop policy if exists "read" on reports;
create policy "read" on reports for select to authenticated using (reporter = auth.uid() or is_admin());
create or replace function my_report_reasons() returns table (reason text, description text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select reason, description, created_at from reports where reported = auth.uid() and status = 'open' order by created_at;
$$;
grant execute on function my_report_reasons() to authenticated;

-- 6. Admins can send notifications (hold/appeal messages from the Admin tab).
drop policy if exists "admin send" on notifications;
create policy "admin send" on notifications for insert to authenticated with check (is_admin());

-- 7. Profiles: members can't edit system fields (join date, username timer, sign-up method, LinkedIn id).
create or replace function check_username_change() returns trigger
language plpgsql as $$
begin
  if new.username is distinct from old.username then
    if new.username !~ '^[a-z0-9_.]{3,30}$' then
      raise exception 'Usernames use 3-30 lowercase letters, numbers, dots or underscores';
    end if;
    if old.username_changed_at is not null and old.username_changed_at > now() - interval '14 days' then
      raise exception 'You can change your username once every 14 days';
    end if;
    new.username_changed_at := now();
  else
    new.username_changed_at := old.username_changed_at;
  end if;
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    new.is_admin := old.is_admin;
    new.status := old.status;
    new.hold_reason := old.hold_reason;
    new.created_at := old.created_at;
    new.signup_method := old.signup_method;
    new.linkedin_id := old.linkedin_id;
  end if;
  return new;
end $$;

-- 8. Room presence: each open room page "checks in" every 30s, so counts are real
--    and rooms nobody is in end automatically.
alter table room_participants add column if not exists last_seen timestamptz not null default now();
grant update (role, hand_raised, last_seen) on room_participants to authenticated;
create or replace function end_stale_rooms() returns void
language sql security definer set search_path = public as $$
  delete from room_participants where last_seen < now() - interval '2 minutes';
  update rooms r set live = false, ended_at = now()
   where r.live and r.created_at < now() - interval '3 minutes'
     and not exists (select 1 from room_participants p where p.room_id = r.id);
$$;
grant execute on function end_stale_rooms() to authenticated;

-- 9. Make sure live updates (chat, notifications, rooms) are switched on. Each table separately,
--    so one already being on doesn't stop the others.
do $$ begin alter publication supabase_realtime add table messages; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table notifications; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table room_participants; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table rooms; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table conversation_members; exception when others then null; end $$;

-- Fix pack 003: profile photo uploads. Safe to run more than once. Also appended to schema.sql.
-- Makes sure the public "avatars" bucket exists (images only, up to 5 MB) and members can
-- add, replace, see and remove only their own photos.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatar upload own" on storage.objects;
create policy "avatar upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatar update own" on storage.objects;
create policy "avatar update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatar read" on storage.objects;
create policy "avatar read" on storage.objects for select to authenticated, anon
  using (bucket_id = 'avatars');
drop policy if exists "avatar delete own" on storage.objects;
create policy "avatar delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- Fix pack 004: online / last seen. Safe to run more than once. Also appended to schema.sql.
-- Only connected members see each other's status, and anyone can switch it off in Settings
-- (then they also can't see others', like WhatsApp).
alter table profiles add column if not exists show_last_seen boolean not null default true;

create table if not exists presence (
  user_id uuid primary key references profiles(id) on delete cascade,
  last_seen timestamptz not null default now()
);
alter table presence enable row level security;
revoke all on presence from anon, authenticated;

create or replace function touch_presence() returns void
language sql security definer set search_path = public as $$
  insert into presence (user_id, last_seen) select auth.uid(), now() where auth.uid() is not null
  on conflict (user_id) do update set last_seen = now();
$$;
grant execute on function touch_presence() to authenticated;

create or replace function get_presence(ids uuid[]) returns table (user_id uuid, last_seen timestamptz)
language sql stable security definer set search_path = public as $$
  select pr.user_id, pr.last_seen
    from presence pr join profiles p on p.id = pr.user_id
   where pr.user_id = any(ids)
     and pr.user_id <> auth.uid()
     and p.show_last_seen
     and (select show_last_seen from profiles where id = auth.uid())
     and are_connected(auth.uid(), pr.user_id);
$$;
grant execute on function get_presence(uuid[]) to authenticated;

-- Fix pack 005: unread message count for the Messages tab. Safe to run more than once. Also appended to schema.sql.
create or replace function unread_chats() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from conversation_members cm
   where cm.user_id = auth.uid()
     and exists (select 1 from messages m where m.conversation_id = cm.conversation_id
                  and m.sender <> auth.uid() and m.created_at > cm.last_read_at);
$$;
grant execute on function unread_chats() to authenticated;

-- Fix pack 006: phone push notifications. Safe to run more than once. Also appended to schema.sql.
-- Each device that turns on alerts saves a subscription. After a member does something that should
-- alert others (sends a message, connects, refers, invites, comments), their app asks the server to
-- deliver the pushes for exactly those items, once.

create table if not exists push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on push_subscriptions (user_id);
alter table push_subscriptions enable row level security;
drop policy if exists "own subs" on push_subscriptions;
create policy "own subs" on push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on push_subscriptions to authenticated;

-- Who caused each notification (triggers run as that member), and whether it has been pushed.
alter table notifications add column if not exists actor uuid default auth.uid();
alter table notifications add column if not exists pushed boolean not null default false;
alter table messages add column if not exists pushed boolean not null default false;
revoke update on messages from authenticated;

-- Returns the pushes this member's recent actions should trigger, and marks them as sent.
create or replace function claim_my_pushes() returns table (endpoint text, p256dh text, auth text, title text, body text, link text)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); nm text;
begin
  if me is null then return; end if;
  select trim(coalesce(salutation || ' ', '') || full_name) into nm from profiles where id = me;

  return query
  with mine as (
    update messages m set pushed = true
     where m.sender = me and not m.pushed and m.created_at > now() - interval '5 minutes'
    returning m.conversation_id, m.body
  )
  select s.endpoint, s.p256dh, s.auth,
         case when c.is_group then nm || ' in ' || coalesce(c.title, 'a group') else nm end,
         left(mine.body, 140), '/messages/' || mine.conversation_id
    from mine
    join conversations c on c.id = mine.conversation_id
    join conversation_members cm on cm.conversation_id = mine.conversation_id and cm.user_id <> me
    join push_subscriptions s on s.user_id = cm.user_id;

  return query
  with mine as (
    update notifications n set pushed = true
     where n.actor = me and n.user_id <> me and not n.pushed and n.created_at > now() - interval '5 minutes'
    returning n.user_id, n.body, n.link
  )
  select s.endpoint, s.p256dh, s.auth, 'PsyHuddle'::text, mine.body, coalesce(mine.link, '/notifications')
    from mine join push_subscriptions s on s.user_id = mine.user_id;
end $$;
grant execute on function claim_my_pushes() to authenticated;

-- Lets the server drop a device whose subscription has expired.
create or replace function drop_push_subscription(ep text) returns void
language sql security definer set search_path = public as $$ delete from push_subscriptions where endpoint = ep; $$;
grant execute on function drop_push_subscription(text) to authenticated;

-- Fix pack 007: phone number on profiles, with an option to hide it. Safe to run more than once. Also appended to schema.sql.
-- Stored in its own table so a hidden number can never be read by other members.
create table if not exists profile_phones (
  user_id uuid primary key references profiles(id) on delete cascade,
  phone text not null default '' check (length(phone) <= 25),
  hide boolean not null default true
);
alter table profile_phones enable row level security;
drop policy if exists "own phone" on profile_phones;
create policy "own phone" on profile_phones for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on profile_phones to authenticated;

-- A member's phone as other members may see it (null when hidden or blocked).
create or replace function member_phone(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select nullif(ph.phone, '') from profile_phones ph
   where ph.user_id = uid
     and (uid = auth.uid() or (not ph.hide and is_active()
          and not exists (select 1 from blocks b where (b.blocker = uid and b.blocked = auth.uid()) or (b.blocker = auth.uid() and b.blocked = uid))));
$$;
grant execute on function member_phone(uuid) to authenticated;

-- Include the phone number in "Download my data".
create or replace function export_my_data() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'phone', (select to_jsonb(ph) from profile_phones ph where user_id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'exported_at', now()
  );
$$;

-- Fix pack 008: how members deliver sessions (online, in-person, ...). Safe to run more than once. Also appended to schema.sql.
alter table profiles add column if not exists session_modes text[] not null default '{}';

-- Fix pack 009: sign in with the phone number on your profile, using your normal password. Safe to run more than once. Also appended to schema.sql.
-- The sign-in page sends phone + password here. Only when the password is right does it hand back the
-- account's email, which the page then uses for a normal email + password sign-in. A wrong password
-- reveals nothing, and 5 wrong tries on one number lock that number out of phone sign-in for 15 minutes.
create table if not exists phone_login_attempts (
  phone_digits text not null,
  at timestamptz not null default now()
);
create index if not exists phone_login_attempts_idx on phone_login_attempts (phone_digits, at);
alter table phone_login_attempts enable row level security; -- no policies: only the function below touches it

create or replace function phone_login_email(p_phone text, p_password text) returns text
language plpgsql volatile security definer set search_path = public, extensions, auth as $$
declare
  d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  found_email text;
begin
  if length(d) < 7 or length(d) > 15 or coalesce(p_password, '') = '' then return null; end if;
  delete from phone_login_attempts where at < now() - interval '1 day';
  if (select count(*) from phone_login_attempts where phone_digits = d and at > now() - interval '15 minutes') >= 5 then
    raise exception 'Too many tries with this number. Please wait 15 minutes or sign in with your email.';
  end if;
  -- Match the full number, or the same number typed without its country code (last 10 digits).
  select u.email into found_email
    from profile_phones ph join auth.users u on u.id = ph.user_id
   where ph.phone <> ''
     and (regexp_replace(ph.phone, '\D', '', 'g') = d
          or (length(d) >= 10 and right(regexp_replace(ph.phone, '\D', '', 'g'), 10) = right(d, 10)))
     and u.encrypted_password is not null and u.encrypted_password <> ''
     and u.encrypted_password = crypt(p_password, u.encrypted_password)
   limit 1;
  if found_email is null then
    insert into phone_login_attempts (phone_digits) values (d);
  end if;
  return found_email;
end $$;
revoke all on function phone_login_email(text, text) from public;
grant execute on function phone_login_email(text, text) to anon, authenticated;

-- Fix pack 010: when someone starts a public voice room, tell their connections (in-app and push). Safe to run more than once. Also appended to schema.sql.
create or replace function notify_room_started() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if new.is_private or not new.live then return new; end if;
  select trim(coalesce(salutation || ' ', '') || full_name) into nm from profiles where id = new.host;
  nm := coalesce(nullif(nm, ''), 'A connection');
  insert into notifications (user_id, kind, body, link)
  select case when c.requester = new.host then c.addressee else c.requester end,
         'room', nm || ' started a live voice room: "' || new.title || '"', '/rooms/' || new.id
    from connections c
   where c.status = 'accepted' and new.host in (c.requester, c.addressee)
     and not exists (select 1 from blocks b where (b.blocker = c.requester and b.blocked = c.addressee) or (b.blocker = c.addressee and b.blocked = c.requester));
  return new;
end $$;
drop trigger if exists rooms_notify_start on rooms;
create trigger rooms_notify_start after insert on rooms for each row execute function notify_room_started();

-- Fix pack 011: "Invite up" in a public room now asks the listener first. They join the speakers only if they accept. Safe to run more than once. Also appended to schema.sql.
alter table room_participants add column if not exists invited_up boolean not null default false;
grant update (role, hand_raised, last_seen, invited_up) on room_participants to authenticated;

create or replace function guard_room_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare mod boolean := is_room_mod(old.room_id);
begin
  -- Only the host or a moderator can send an invitation to speak; the listener can decline it.
  if new.invited_up and not old.invited_up and not mod then raise exception 'Only the host or a moderator can invite someone to speak'; end if;
  if new.role is distinct from old.role then
    if old.user_id = auth.uid() and old.role = 'listener' and new.role = 'speaker' and old.invited_up then
      null; -- accepting an invitation to speak
    elsif old.user_id = auth.uid() and new.role = 'listener' and old.role in ('speaker','moderator') then
      null; -- stepping down from the stage
    elsif not mod then
      raise exception 'Only the host or a moderator can change roles';
    elsif new.role in ('host','moderator') and not exists (select 1 from rooms where id = old.room_id and host = auth.uid()) then
      raise exception 'Only the host can appoint moderators';
    end if;
    new.invited_up := false;
    new.hand_raised := false;
  end if;
  return new;
end $$;

-- Fix pack 012: keep people in a voice room while their app is minimised. Safe to run more than once. Also appended to schema.sql.
-- Phones slow down minimised apps, so check-ins can arrive only once a minute. Wait 5 minutes (was 2)
-- before treating someone as gone, and before ending a room that nobody is in.
create or replace function end_stale_rooms() returns void
language sql security definer set search_path = public as $$
  delete from room_participants where last_seen < now() - interval '5 minutes';
  update rooms r set live = false, ended_at = now()
   where r.live and r.created_at < now() - interval '3 minutes'
     and not exists (select 1 from room_participants p where p.room_id = r.id);
$$;
grant execute on function end_stale_rooms() to authenticated;

-- Fix pack 013: text chat inside voice rooms. Safe to run more than once. Also appended to schema.sql.
-- Only people who are in the room right now can read or send. Members who blocked each other don't see each
-- other's messages. Rooms are not recorded, so the chat is wiped as soon as the room ends.
create table if not exists room_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms on delete cascade,
  sender uuid not null references profiles on delete cascade,
  body text not null check (length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists room_messages_room_idx on room_messages (room_id, created_at);
alter table room_messages enable row level security;

create or replace function in_room(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from room_participants where room_id = rid and user_id = auth.uid());
$$;
-- Checks blocks in both directions (the blocks table itself only shows you the blocks you made).
create or replace function blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;
create or replace function room_is_live(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select live from rooms where id = rid), false);
$$;

drop policy if exists "read" on room_messages;
create policy "read" on room_messages for select to authenticated using (
  in_room(room_id) and not blocked_between(auth.uid(), sender));
drop policy if exists "send" on room_messages;
create policy "send" on room_messages for insert to authenticated with check (
  sender = auth.uid() and is_active() and in_room(room_id) and room_is_live(room_id));
-- You can delete your own message; the host, a moderator or an admin can remove anyone's.
drop policy if exists "delete" on room_messages;
create policy "delete" on room_messages for delete to authenticated using (
  sender = auth.uid() or is_room_mod(room_id) or is_admin());

revoke update on room_messages from authenticated;
grant select, insert, delete on room_messages to authenticated;
grant execute on function in_room(uuid), room_is_live(uuid), blocked_between(uuid, uuid) to authenticated;

create or replace function clear_room_chat() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.live and not new.live then delete from room_messages where room_id = new.id; end if;
  return new;
end $$;
drop trigger if exists rooms_clear_chat on rooms;
create trigger rooms_clear_chat after update on rooms for each row execute function clear_room_chat();

do $$ begin alter publication supabase_realtime add table room_messages; exception when others then null; end $$;


-- Fix pack 014: blocking now hides feed content in both directions. Safe to run more than once. Also appended to schema.sql.
-- The old post rule looked up the blocks table directly, but members can only read the blocks they made themselves,
-- so a person you blocked could still see your posts. These rules use blocked_between(), which checks both directions.
-- Between two members who blocked each other: no posts, no comments, no likes either way, and neither can
-- comment on or like the other's posts.
create or replace function blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;
grant execute on function blocked_between(uuid, uuid) to authenticated;

drop policy if exists "read" on posts;
create policy "read" on posts for select to authenticated using (not blocked_between(auth.uid(), author));

-- Comments: hidden when you and the commenter blocked each other, or when the post itself is hidden from you.
drop policy if exists "read" on comments;
create policy "read" on comments for select to authenticated using (
  not blocked_between(auth.uid(), author)
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));
drop policy if exists "create" on comments;
create policy "create" on comments for insert to authenticated with check (
  author = auth.uid() and is_active()
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));

-- Likes: you don't see likes from someone you blocked (or who blocked you), and can't like their posts.
drop policy if exists "read" on post_likes;
create policy "read" on post_likes for select to authenticated using (
  not blocked_between(auth.uid(), user_id)
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));
drop policy if exists "write own" on post_likes;
create policy "write own" on post_likes for all to authenticated using (user_id = auth.uid()) with check (
  user_id = auth.uid()
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));
-- Fix pack 015: Mentorship ("ask a senior") and the Research board. Safe to run more than once. Also appended to schema.sql.
--
-- Mentorship
--   * Any member except students can offer to mentor, on chosen topics. They can pause their offer any time.
--   * Any member can ask a mentor for help on one topic. The mentor accepts or declines; the asker can withdraw.
--   * Accepting connects the two of them (if they weren't already), so they can message under the usual rules.
--   * Both sides get a notification. Blocking either way hides offers and stops new requests.
-- Research board
--   * Any active member can post a call for participants, co-authors, a supervisor or collaborators.
--   * Posts from or to someone you blocked (or who blocked you) are hidden. Authors can close or delete their posts.
--   * There is no new messaging path: to reply, you message the poster if connected, or send a connection request.

-- ---------- Mentorship ----------
create table if not exists mentor_offers (
  user_id uuid primary key references profiles on delete cascade,
  topics text[] not null default '{}' check (cardinality(topics) between 1 and 12),
  note text check (note is null or length(note) <= 600),
  open boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists mentor_requests (
  id uuid primary key default gen_random_uuid(),
  mentee uuid not null references profiles on delete cascade,
  mentor uuid not null references profiles on delete cascade,
  topic text not null check (length(topic) between 1 and 80),
  message text not null check (length(message) between 10 and 1000),
  status text not null default 'pending' check (status in ('pending','accepted','declined','withdrawn','ended')),
  response_note text check (response_note is null or length(response_note) <= 500),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  check (mentee <> mentor)
);
create index if not exists mentor_requests_mentor_idx on mentor_requests (mentor, created_at desc);
create index if not exists mentor_requests_mentee_idx on mentor_requests (mentee, created_at desc);
-- Only one open (pending or accepted) request between the same two people at a time.
create unique index if not exists mentor_requests_one_open on mentor_requests (mentee, mentor) where status in ('pending','accepted');

-- Students can't offer to mentor.
create or replace function check_mentor_offer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select role from profiles where id = new.user_id) = 'student' then
    raise exception 'Students can ask for a mentor but can''t offer mentoring yet';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists mentor_offers_check on mentor_offers;
create trigger mentor_offers_check before insert or update on mentor_offers for each row execute function check_mentor_offer();

-- New requests: the mentor must have an open offer, and nobody may be blocked either way.
create or replace function check_mentor_request() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from mentor_offers o join profiles p on p.id = o.user_id
                  where o.user_id = new.mentor and o.open and p.status = 'active') then
    raise exception 'This member isn''t taking mentoring requests right now';
  end if;
  if blocked_between(new.mentee, new.mentor) then
    raise exception 'You can''t send a request to this member';
  end if;
  new.status := 'pending'; new.response_note := null; new.responded_at := null; new.created_at := now();
  return new;
end $$;
drop trigger if exists mentor_requests_check on mentor_requests;
create trigger mentor_requests_check before insert on mentor_requests for each row execute function check_mentor_request();

-- Status changes: mentor accepts/declines a pending request; mentee withdraws a pending one;
-- either side can end an accepted one. Nothing else about a request can be edited.
create or replace function guard_mentor_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if new.mentee <> old.mentee or new.mentor <> old.mentor or new.topic <> old.topic
     or new.message <> old.message or new.created_at <> old.created_at then
    raise exception 'Only the status of a request can change';
  end if;
  if new.status = old.status then return new; end if;
  if old.status = 'pending' and new.status in ('accepted','declined') and me = old.mentor then null;
  elsif old.status = 'pending' and new.status = 'withdrawn' and me = old.mentee then null;
  elsif old.status = 'accepted' and new.status = 'ended' and me in (old.mentee, old.mentor) then null;
  else raise exception 'That change isn''t allowed';
  end if;
  if new.status <> 'declined' then new.response_note := old.response_note; end if;
  new.responded_at := now();
  return new;
end $$;
drop trigger if exists mentor_requests_guard on mentor_requests;
create trigger mentor_requests_guard before update on mentor_requests for each row execute function guard_mentor_request();

-- A connection made by accepting a mentoring request shouldn't also say "wants to connect".
create or replace function notify_connection() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if tg_op = 'INSERT' and new.status = 'pending' then
    select full_name into nm from profiles where id = new.requester;
    insert into notifications (user_id, kind, body, link) values (new.addressee, 'connection', nm || ' wants to connect', '/network');
  elsif tg_op = 'UPDATE' and new.status = 'accepted' and old.status <> 'accepted' then
    select full_name into nm from profiles where id = new.addressee;
    insert into notifications (user_id, kind, body, link) values (new.requester, 'connection', nm || ' accepted your request', '/u/' || (select username from profiles where id = new.addressee));
  end if;
  return new;
end $$;

-- Notifications, and connecting the pair when a request is accepted.
create or replace function after_mentor_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text;
begin
  if tg_op = 'INSERT' then
    select full_name into nm from profiles where id = new.mentee;
    insert into notifications (user_id, kind, body, link)
      values (new.mentor, 'mentorship', nm || ' asked you to mentor them on ' || new.topic, '/mentorship?tab=requests');
  elsif new.status <> old.status then
    if new.status = 'accepted' then
      update connections set status = 'accepted', responded_at = now()
       where status <> 'accepted'
         and ((requester = new.mentee and addressee = new.mentor) or (requester = new.mentor and addressee = new.mentee));
      if not exists (select 1 from connections where (requester = new.mentee and addressee = new.mentor) or (requester = new.mentor and addressee = new.mentee)) then
        insert into connections (requester, addressee, status, note, responded_at)
          values (new.mentee, new.mentor, 'accepted', 'Mentorship: ' || new.topic, now());
      end if;
      select full_name into nm from profiles where id = new.mentor;
      insert into notifications (user_id, kind, body, link)
        values (new.mentee, 'mentorship', nm || ' accepted your mentoring request. You''re now connected and can message.', '/mentorship?tab=requests');
    elsif new.status = 'declined' then
      select full_name into nm from profiles where id = new.mentor;
      insert into notifications (user_id, kind, body, link)
        values (new.mentee, 'mentorship', nm || ' can''t mentor you right now', '/mentorship?tab=requests');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists mentor_requests_after on mentor_requests;
create trigger mentor_requests_after after insert or update on mentor_requests for each row execute function after_mentor_request();

alter table mentor_offers enable row level security;
alter table mentor_requests enable row level security;

drop policy if exists "read" on mentor_offers;
create policy "read" on mentor_offers for select to authenticated using (user_id = auth.uid() or not blocked_between(auth.uid(), user_id));
drop policy if exists "write own" on mentor_offers;
create policy "write own" on mentor_offers for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and is_active());

drop policy if exists "read own" on mentor_requests;
create policy "read own" on mentor_requests for select to authenticated using (auth.uid() in (mentee, mentor) or is_admin());
drop policy if exists "ask" on mentor_requests;
create policy "ask" on mentor_requests for insert to authenticated with check (mentee = auth.uid() and is_active());
drop policy if exists "respond" on mentor_requests;
create policy "respond" on mentor_requests for update to authenticated using (auth.uid() in (mentee, mentor));
grant select, insert, update, delete on mentor_offers to authenticated;
grant select, insert, update on mentor_requests to authenticated;

-- ---------- Research board ----------
create table if not exists research_posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references profiles on delete cascade,
  kind text not null check (kind in ('participants','coauthor','supervisor','collaborator')),
  title text not null check (length(title) between 5 and 140),
  body text not null check (length(body) between 20 and 3000),
  topic text not null default 'general' check (length(topic) between 1 and 40),
  mode text not null default 'online' check (mode in ('online','in_person','either')),
  location text check (location is null or length(location) <= 80),
  deadline date,
  link text check (link is null or (length(link) <= 300 and link ~* '^https?://')),
  open boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists research_posts_created_idx on research_posts (created_at desc);

alter table research_posts enable row level security;
drop policy if exists "read" on research_posts;
create policy "read" on research_posts for select to authenticated using (not blocked_between(auth.uid(), author));
drop policy if exists "create" on research_posts;
create policy "create" on research_posts for insert to authenticated with check (author = auth.uid() and is_active());
drop policy if exists "edit own" on research_posts;
create policy "edit own" on research_posts for update to authenticated using (author = auth.uid()) with check (author = auth.uid());
drop policy if exists "delete" on research_posts;
create policy "delete" on research_posts for delete to authenticated using (author = auth.uid() or is_admin());
grant select, insert, update, delete on research_posts to authenticated;

-- Include the new data in "Download my data".
create or replace function export_my_data() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'phone', (select to_jsonb(ph) from profile_phones ph where user_id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'mentor_offer', (select to_jsonb(o) from mentor_offers o where user_id = auth.uid()),
    'mentor_requests', (select coalesce(jsonb_agg(r), '[]') from mentor_requests r where auth.uid() in (mentee, mentor)),
    'research_posts', (select coalesce(jsonb_agg(r), '[]') from research_posts r where author = auth.uid()),
    'exported_at', now()
  );
$$;


-- ================= Fix pack 016: resource library and bookmarks =================
-- Fix pack 016: Resource library and bookmarks. Safe to run more than once. Also appended to schema.sql.
-- Members share papers, tools, reading lists and links. Others browse, filter by topic, search, mark "Helpful",
-- and save to a personal Saved list. Blocking hides resources both ways. Three reports from different members
-- (each a member for 7+ days) hide a link until an admin looks at it. Authors and admins can delete.

-- Same helper as fix 014, repeated here so this pack works even if 014 was not run yet.
create or replace function blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;
grant execute on function blocked_between(uuid, uuid) to authenticated;

create table if not exists resources (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references profiles on delete cascade,
  title text not null check (length(btrim(title)) between 3 and 200),
  url text not null check (url ~* '^https?://[^\s/$.?#][^\s]*$' and length(url) <= 2000),
  description text check (description is null or length(description) <= 600),
  kind text not null default 'link' check (kind in ('paper','tool','reading_list','video','course','link')),
  topics text[] not null default '{}' check (cardinality(topics) <= 3),
  hidden boolean not null default false,   -- set by 3 reports, or by an admin
  created_at timestamptz not null default now()
);
create index if not exists resources_created_idx on resources (created_at desc);
create index if not exists resources_topics_idx on resources using gin (topics);
-- The same link can only be in the library once (compared without "www." and a trailing slash).
create or replace function resource_url_key(u text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(lower(btrim(u)), '^https?://(www\.)?', ''), '/+$', '');
$$;
create unique index if not exists resources_url_key on resources (resource_url_key(url));

create table if not exists resource_votes (
  resource_id uuid not null references resources on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (resource_id, user_id)
);

create table if not exists resource_saves (
  resource_id uuid not null references resources on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (resource_id, user_id)
);

create table if not exists resource_reports (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references resources on delete cascade,
  reporter uuid not null references profiles on delete cascade,
  reason text not null,
  description text check (description is null or length(description) <= 1000),
  status text not null default 'open' check (status in ('open','upheld','dismissed')),
  created_at timestamptz not null default now(),
  unique (resource_id, reporter)
);

-- Topics must be real feed topics; trims and de-duplicates them.
create or replace function check_resource() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title);
  new.url := btrim(new.url);
  new.description := nullif(btrim(coalesce(new.description, '')), '');
  new.topics := coalesce((select array_agg(distinct t) from unnest(new.topics) t), '{}');
  if exists (select 1 from unnest(new.topics) t where not exists (select 1 from topics where slug = t)) then
    raise exception 'Unknown topic';
  end if;
  return new;
end $$;
drop trigger if exists resources_check on resources;
create trigger resources_check before insert or update on resources for each row execute function check_resource();

-- 3 open reports from different members who joined 7+ days ago => link hidden; the sharer is told.
create or replace function apply_resource_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; who uuid; t text;
begin
  select count(distinct r.reporter) into n from resource_reports r
    join profiles p on p.id = r.reporter
    where r.resource_id = new.resource_id and r.status = 'open' and p.created_at <= now() - interval '7 days';
  if n >= 3 then
    update resources set hidden = true where id = new.resource_id and not hidden returning author, title into who, t;
    if who is not null then
      insert into notifications (user_id, kind, body, link)
        values (who, 'admin', 'Your shared link "' || left(t, 60) || '" was hidden after several reports. An admin will review it.', '/library');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists resource_reports_hide on resource_reports;
create trigger resource_reports_hide after insert on resource_reports for each row execute function apply_resource_report();

alter table resources enable row level security;
alter table resource_votes enable row level security;
alter table resource_saves enable row level security;
alter table resource_reports enable row level security;

-- Can I see this resource? Not if either of us blocked the other; hidden ones only for the sharer and admins.
create or replace function can_see_resource(rid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from resources r where r.id = rid
    and not blocked_between(auth.uid(), r.author)
    and (not r.hidden or r.author = auth.uid() or is_admin()));
$$;
grant execute on function can_see_resource(uuid) to authenticated;

drop policy if exists "read" on resources;
create policy "read" on resources for select to authenticated using (
  not blocked_between(auth.uid(), author) and (not hidden or author = auth.uid() or is_admin()));
drop policy if exists "create" on resources;
create policy "create" on resources for insert to authenticated with check (author = auth.uid() and is_active() and not hidden);
-- Only admins can change a resource (to hide or restore it). Sharers delete and re-share instead.
drop policy if exists "admin update" on resources;
create policy "admin update" on resources for update to authenticated using (is_admin());
drop policy if exists "delete" on resources;
create policy "delete" on resources for delete to authenticated using (author = auth.uid() or is_admin());

-- Helpful marks: you don't see marks from people you blocked (or who blocked you).
drop policy if exists "read" on resource_votes;
create policy "read" on resource_votes for select to authenticated using (
  not blocked_between(auth.uid(), user_id) and can_see_resource(resource_id));
drop policy if exists "add own" on resource_votes;
create policy "add own" on resource_votes for insert to authenticated with check (
  user_id = auth.uid() and is_active() and can_see_resource(resource_id));
drop policy if exists "remove own" on resource_votes;
create policy "remove own" on resource_votes for delete to authenticated using (user_id = auth.uid());

-- Saved list is private to each member.
drop policy if exists "own" on resource_saves;
create policy "own" on resource_saves for select to authenticated using (user_id = auth.uid());
drop policy if exists "add own" on resource_saves;
create policy "add own" on resource_saves for insert to authenticated with check (user_id = auth.uid() and can_see_resource(resource_id));
drop policy if exists "remove own" on resource_saves;
create policy "remove own" on resource_saves for delete to authenticated using (user_id = auth.uid());

drop policy if exists "create" on resource_reports;
create policy "create" on resource_reports for insert to authenticated with check (
  reporter = auth.uid() and status = 'open' and can_see_resource(resource_id)
  and not exists (select 1 from resources r where r.id = resource_id and r.author = auth.uid()));
drop policy if exists "read" on resource_reports;
create policy "read" on resource_reports for select to authenticated using (reporter = auth.uid() or is_admin());
drop policy if exists "admin" on resource_reports;
create policy "admin" on resource_reports for update to authenticated using (is_admin());

grant select, insert, update, delete on resources, resource_votes, resource_saves, resource_reports to authenticated;

-- Fix pack 017: events calendar (webinars, workshops, conferences). Safe to run more than once. Also appended to schema.sql.
-- Members post events, others browse upcoming ones and tap "I'm going" (with an optional reminder).
-- Blocking hides events both ways. Anyone can report an event as spam or misleading; 3 reports from
-- members who joined 7+ days ago hide it until an admin looks. Members on hold can't post or join.

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references profiles on delete cascade,
  title text not null check (length(trim(title)) between 3 and 140),
  description text not null default '' check (length(description) <= 3000),
  kind text not null default 'webinar' check (kind in ('webinar','workshop','conference','talk','other')),
  starts_at timestamptz not null,
  ends_at timestamptz,
  time_zone text not null default 'Asia/Kolkata',          -- the zone the host entered the time in
  format text not null default 'online' check (format in ('online','in_person','hybrid')),
  venue text check (length(venue) <= 200),
  city text check (length(city) <= 80),
  country text check (length(country) <= 80),
  link text check (link is null or link ~* '^https?://'),
  topics text[] not null default '{}',
  is_free boolean not null default true,
  cost_note text check (length(cost_note) <= 140),
  organiser text check (length(organiser) <= 120),
  going_count int not null default 0,
  hidden boolean not null default false,                    -- hidden after reports, until an admin decides
  created_at timestamptz not null default now(),
  check (ends_at is null or ends_at >= starts_at),
  check (format = 'online' or coalesce(city, venue) is not null)
);
create index if not exists events_starts_idx on events (starts_at);

create table if not exists event_going (
  event_id uuid not null references events on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  remind text not null default 'none' check (remind in ('none','1h','1d')),
  reminded boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
create index if not exists event_going_user_idx on event_going (user_id);

create table if not exists event_reports (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  reporter uuid not null references profiles on delete cascade,
  reason text not null,
  note text check (length(note) <= 1000),
  status text not null default 'open' check (status in ('open','dismissed')),
  created_at timestamptz not null default now(),
  unique (event_id, reporter)
);

alter table events enable row level security;
alter table event_going enable row level security;
alter table event_reports enable row level security;
grant select, insert, update, delete on events, event_going to authenticated;
grant select, insert, update on event_reports to authenticated;
-- going_count and hidden are kept by the database, not by members.
revoke update on events from authenticated;
grant update (title, description, kind, starts_at, ends_at, time_zone, format, venue, city, country, link, topics, is_free, cost_note, organiser) on events to authenticated;
grant update (hidden) on events to authenticated;  -- the row rule below lets only admins change it

-- Events: hidden both ways between members who blocked each other. Reported-hidden events show only to the host and admins.
drop policy if exists "read" on events;
create policy "read" on events for select to authenticated using (
  not blocked_between(auth.uid(), host) and (not hidden or host = auth.uid() or is_admin()));
drop policy if exists "create" on events;
create policy "create" on events for insert to authenticated with check (host = auth.uid() and is_active() and not hidden and going_count = 0);
drop policy if exists "edit own" on events;
create policy "edit own" on events for update to authenticated using (host = auth.uid() or is_admin()) with check (host = auth.uid() or is_admin());
drop policy if exists "delete own" on events;
create policy "delete own" on events for delete to authenticated using (host = auth.uid() or is_admin());

-- Only admins may flip "hidden"; hosts editing their own event keep whatever it was.
create or replace function guard_event_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hidden is distinct from old.hidden and not is_admin() and current_setting('psy.system', true) is distinct from 'on' then
    new.hidden := old.hidden;
  end if;
  new.going_count := old.going_count;
  if current_setting('psy.system', true) = 'on' then
    new.going_count := (select count(*) from event_going where event_id = new.id);
  end if;
  return new;
end $$;
drop trigger if exists events_guard on events;
create trigger events_guard before update on events for each row execute function guard_event_update();

-- Going: you can see who's going except people you blocked (or who blocked you). You can only add yourself.
drop policy if exists "read" on event_going;
create policy "read" on event_going for select to authenticated using (
  user_id = auth.uid() or (not blocked_between(auth.uid(), user_id)
  and exists (select 1 from events e where e.id = event_id and not blocked_between(auth.uid(), e.host) and not e.hidden)));
drop policy if exists "join" on event_going;
create policy "join" on event_going for insert to authenticated with check (
  user_id = auth.uid() and is_active() and not reminded
  and exists (select 1 from events e where e.id = event_id and not e.hidden and not blocked_between(auth.uid(), e.host)
              and coalesce(e.ends_at, e.starts_at + interval '3 hours') > now()));
drop policy if exists "change own" on event_going;
create policy "change own" on event_going for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "leave" on event_going;
create policy "leave" on event_going for delete to authenticated using (user_id = auth.uid());

-- Changing the reminder choice re-arms it.
create or replace function event_going_rearm() returns trigger language plpgsql as $$
begin
  if new.remind is distinct from old.remind then new.reminded := false; end if;
  return new;
end $$;
drop trigger if exists event_going_rearm on event_going;
create trigger event_going_rearm before update on event_going for each row execute function event_going_rearm();

-- Keep the going count on the event (it counts everyone, even people hidden from you).
create or replace function event_going_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare eid uuid := coalesce(new.event_id, old.event_id);
begin
  perform set_config('psy.system', 'on', true);
  update events set going_count = going_count where id = eid;
  perform set_config('psy.system', 'off', true);
  return null;
end $$;
drop trigger if exists event_going_count on event_going;
create trigger event_going_count after insert or delete on event_going for each row execute function event_going_count();

-- Reports: members see only their own; admins see all.
drop policy if exists "read" on event_reports;
create policy "read" on event_reports for select to authenticated using (reporter = auth.uid() or is_admin());
drop policy if exists "report" on event_reports;
create policy "report" on event_reports for insert to authenticated with check (
  reporter = auth.uid() and is_active() and status = 'open'
  and exists (select 1 from events e where e.id = event_id and e.host <> auth.uid()));
drop policy if exists "admin decide" on event_reports;
create policy "admin decide" on event_reports for update to authenticated using (is_admin()) with check (is_admin());

-- 3 open reports from different members who joined 7+ days ago hide the event and tell the host.
create or replace function apply_event_report_hide() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; e events;
begin
  select count(distinct r.reporter) into n from event_reports r join profiles p on p.id = r.reporter
   where r.event_id = new.event_id and r.status = 'open' and p.created_at <= now() - interval '7 days';
  select * into e from events where id = new.event_id;
  if n >= 3 and not e.hidden then
    perform set_config('psy.system', 'on', true);
    update events set hidden = true where id = new.event_id;
    perform set_config('psy.system', 'off', true);
    insert into notifications (user_id, kind, body, link)
      values (e.host, 'event', 'Your event "' || e.title || '" is hidden after several reports. An admin will review it.', '/events/' || e.id);
  end if;
  return new;
end $$;
drop trigger if exists event_reports_hide on event_reports;
create trigger event_reports_hide after insert on event_reports for each row execute function apply_event_report_hide();

-- When a host deletes an upcoming event, tell the people who said they were going.
create or replace function notify_event_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.starts_at > now() then
    insert into notifications (user_id, kind, body, link)
    select g.user_id, 'event', 'Cancelled: "' || old.title || '" was removed by its host.', '/events'
      from event_going g where g.event_id = old.id and g.user_id <> old.host;
  end if;
  return old;
end $$;
drop trigger if exists events_cancelled on events;
create trigger events_cancelled before delete on events for each row execute function notify_event_cancelled();

-- When a host moves the start time, tell the people going and re-arm their reminders.
create or replace function notify_event_moved() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.starts_at is distinct from old.starts_at then
    update event_going set reminded = false where event_id = new.id;
    insert into notifications (user_id, kind, body, link)
    select g.user_id, 'event', 'Time changed: "' || new.title || '" has a new date or time.', '/events/' || new.id
      from event_going g where g.event_id = new.id and g.user_id <> new.host;
  end if;
  return new;
end $$;
drop trigger if exists events_moved on events;
create trigger events_moved after update on events for each row execute function notify_event_moved();

-- Reminders. There is no server clock job on the free plan, so the app calls this every few minutes
-- for whoever is online. It turns every due reminder (for anyone) into a notification, once; the
-- caller's app then sends the phone pushes for them.
create or replace function deliver_event_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then return 0; end if;
  with due as (
    update event_going g set reminded = true
      from events e
     where e.id = g.event_id and not g.reminded and g.remind <> 'none' and not e.hidden
       and e.starts_at > now()
       and e.starts_at - case g.remind when '1h' then interval '1 hour' else interval '1 day' end <= now()
    returning g.user_id, e.id, e.title, e.starts_at
  )
  insert into notifications (user_id, kind, body, link)
  select user_id, 'event',
         'Reminder: "' || title || '" starts in ' ||
           case when starts_at - now() <= interval '90 minutes'
                then greatest(1, round(extract(epoch from starts_at - now()) / 60))::int || ' min'
                else round(extract(epoch from starts_at - now()) / 3600)::int || ' hours' end || '.',
         '/events/' || id
    from due;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function deliver_event_reminders() to authenticated;

-- Event alerts, like other notifications, go out as phone pushes.
-- (claim_my_pushes already sends any notification the caller caused for someone else.)

-- Fix pack 018: follow topics, a "Helpful" reaction next to likes, and saved posts. Safe to run more than once. Also appended to schema.sql.
-- Block rules match fix 014: between two members who blocked each other, neither sees the other's Helpful marks,
-- and neither can mark or save the other's posts. Saved posts by someone you later block simply disappear from
-- your Saved list (the post itself is hidden from you), and come back if you unblock.

-- Topics you follow. Only you can see or change your own list.
create table if not exists topic_follows (
  user_id uuid not null references profiles on delete cascade,
  topic text not null references topics(slug) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, topic)
);
alter table topic_follows enable row level security;
drop policy if exists "own" on topic_follows;
create policy "own" on topic_follows for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- "Helpful": a second reaction, separate from likes, with its own count and list of who marked it.
create table if not exists post_helpful (
  post_id uuid not null references posts on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table post_helpful enable row level security;
drop policy if exists "read" on post_helpful;
create policy "read" on post_helpful for select to authenticated using (
  not blocked_between(auth.uid(), user_id)
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));
drop policy if exists "write own" on post_helpful;
create policy "write own" on post_helpful for all to authenticated using (user_id = auth.uid()) with check (
  user_id = auth.uid()
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));

-- Saved posts: private to you. Nobody, not even the author, can see who saved a post.
create table if not exists saved_posts (
  user_id uuid not null references profiles on delete cascade,
  post_id uuid not null references posts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists saved_posts_recent_idx on saved_posts (user_id, created_at desc);
alter table saved_posts enable row level security;
drop policy if exists "own" on saved_posts;
create policy "own" on saved_posts for all to authenticated using (user_id = auth.uid()) with check (
  user_id = auth.uid()
  and exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));

-- Your data download now includes topics you follow, posts you marked helpful, and your saved posts.
-- Built on fix 015 (mentorship): its keys are kept when those tables exist, so this works with or without 015.
create or replace function export_my_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d jsonb; extra jsonb;
begin
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'phone', (select to_jsonb(ph) from profile_phones ph where user_id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'topics_followed', (select coalesce(jsonb_agg(x), '[]') from topic_follows x where user_id = auth.uid()),
    'marked_helpful', (select coalesce(jsonb_agg(x), '[]') from post_helpful x where user_id = auth.uid()),
    'saved_posts', (select coalesce(jsonb_agg(x), '[]') from saved_posts x where user_id = auth.uid()),
    'exported_at', now()
  ) into d;
  if to_regclass('public.mentor_offers') is not null then
    execute $q$ select jsonb_build_object(
      'mentor_offer', (select to_jsonb(o) from mentor_offers o where user_id = auth.uid()),
      'mentor_requests', (select coalesce(jsonb_agg(r), '[]') from mentor_requests r where auth.uid() in (mentee, mentor)),
      'research_posts', (select coalesce(jsonb_agg(r), '[]') from research_posts r where author = auth.uid())) $q$ into extra;
    d := d || extra;
  end if;
  return d;
end $$;

-- Fix pack 019: scheduled voice rooms with RSVPs and reminders. Safe to run more than once. Also appended to schema.sql.
-- A host plans a public or private room for later. Members tap "Going" or "Remind me".
-- 15 minutes before, everyone who RSVPed (and the host) gets an in-app + phone alert, and when the host
-- starts it they get "live now". Private plans are seen only by the host and the people invited.
-- Blocks work both ways: you never see plans from someone you blocked or who blocked you.
-- Notification kinds: 'room_plan' = news about a plan (no pop-up); 'room' = reminders and "live now" (pop-up).

-- ---------- Tables ----------
create table if not exists scheduled_rooms (
  id uuid primary key default gen_random_uuid(),
  host uuid not null references profiles on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  about text check (about is null or char_length(about) <= 600),
  is_private boolean not null default false,
  starts_at timestamptz not null,
  duration_min int not null default 60 check (duration_min between 15 and 240),
  room_id uuid references rooms on delete set null,   -- set when the host starts it
  cancelled_at timestamptz,
  soon_sent boolean not null default false,           -- the "starts in 15 minutes" alert went out
  host_nudged boolean not null default false,         -- the host got "time to start"
  created_at timestamptz not null default now()
);
create index if not exists scheduled_rooms_starts_idx on scheduled_rooms (starts_at);

create table if not exists scheduled_room_invites (
  sroom_id uuid not null references scheduled_rooms on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  primary key (sroom_id, user_id)
);

create table if not exists scheduled_room_rsvps (
  sroom_id uuid not null references scheduled_rooms on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  going boolean not null default true,                -- true = "Going", false = just "Remind me"
  created_at timestamptz not null default now(),
  primary key (sroom_id, user_id)
);

-- Settings only the database can read (the reminder key and the app's web address).
create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('reminder_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psyhuddle.com') on conflict do nothing;

-- ---------- Who can see what ----------
create or replace function blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a));
$$;

create or replace function can_see_sroom(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from scheduled_rooms s
     where s.id = sid
       and (s.host = auth.uid()
            or (not blocked_between(s.host, auth.uid())
                and (not s.is_private or exists (select 1 from scheduled_room_invites i where i.sroom_id = s.id and i.user_id = auth.uid())))));
$$;
create or replace function is_sroom_host(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from scheduled_rooms where id = sid and host = auth.uid());
$$;
grant execute on function blocked_between(uuid, uuid), can_see_sroom(uuid), is_sroom_host(uuid) to authenticated;

alter table scheduled_rooms enable row level security;
alter table scheduled_room_invites enable row level security;
alter table scheduled_room_rsvps enable row level security;

drop policy if exists "read" on scheduled_rooms;
create policy "read" on scheduled_rooms for select to authenticated using (can_see_sroom(id));
drop policy if exists "create" on scheduled_rooms;
create policy "create" on scheduled_rooms for insert to authenticated with check (
  host = auth.uid() and is_active() and cancelled_at is null and room_id is null
  and starts_at > now() - interval '5 minutes' and starts_at < now() + interval '120 days');
drop policy if exists "host edit" on scheduled_rooms;
create policy "host edit" on scheduled_rooms for update to authenticated using (host = auth.uid()) with check (host = auth.uid());
revoke update on scheduled_rooms from authenticated;
grant select, insert on scheduled_rooms to authenticated;
grant update (title, about, is_private, starts_at, duration_min, cancelled_at) on scheduled_rooms to authenticated;

drop policy if exists "read" on scheduled_room_invites;
create policy "read" on scheduled_room_invites for select to authenticated using (user_id = auth.uid() or is_sroom_host(sroom_id));
drop policy if exists "host invites" on scheduled_room_invites;
create policy "host invites" on scheduled_room_invites for insert to authenticated with check (
  is_sroom_host(sroom_id) and are_connected(auth.uid(), user_id));
drop policy if exists "host removes" on scheduled_room_invites;
create policy "host removes" on scheduled_room_invites for delete to authenticated using (is_sroom_host(sroom_id));
grant select, insert, delete on scheduled_room_invites to authenticated;

drop policy if exists "read" on scheduled_room_rsvps;
create policy "read" on scheduled_room_rsvps for select to authenticated using (
  user_id = auth.uid() or (can_see_sroom(sroom_id) and not blocked_between(user_id, auth.uid())));
drop policy if exists "rsvp" on scheduled_room_rsvps;
create policy "rsvp" on scheduled_room_rsvps for insert to authenticated with check (
  user_id = auth.uid() and is_active() and can_see_sroom(sroom_id)
  and exists (select 1 from scheduled_rooms s where s.id = sroom_id and s.cancelled_at is null and s.starts_at > now() - interval '3 hours'));
drop policy if exists "change own" on scheduled_room_rsvps;
create policy "change own" on scheduled_room_rsvps for update to authenticated using (user_id = auth.uid());
drop policy if exists "remove own" on scheduled_room_rsvps;
create policy "remove own" on scheduled_room_rsvps for delete to authenticated using (user_id = auth.uid() or is_sroom_host(sroom_id));
revoke update on scheduled_room_rsvps from authenticated;
grant select, insert, delete on scheduled_room_rsvps to authenticated;
grant update (going) on scheduled_room_rsvps to authenticated;

-- ---------- Alerts the host's own actions cause (sent by the host's app, like other alerts) ----------
create or replace function host_name(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(trim(coalesce(salutation || ' ', '') || full_name), ''), 'A member') from profiles where id = uid;
$$;

-- New public plan: tell the host's connections. Private plans are announced per invite instead.
create or replace function notify_sroom_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_private then return new; end if;
  insert into notifications (user_id, kind, body, link)
  select case when c.requester = new.host then c.addressee else c.requester end,
         'room_plan', host_name(new.host) || ' scheduled a voice room: "' || new.title || '"', '/rooms/upcoming/' || new.id
    from connections c
   where c.status = 'accepted' and new.host in (c.requester, c.addressee)
     and not blocked_between(c.requester, c.addressee);
  return new;
end $$;
drop trigger if exists scheduled_rooms_notify_create on scheduled_rooms;
create trigger scheduled_rooms_notify_create after insert on scheduled_rooms for each row execute function notify_sroom_created();

create or replace function notify_sroom_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare s scheduled_rooms;
begin
  select * into s from scheduled_rooms where id = new.sroom_id;
  if s.cancelled_at is null and s.room_id is null then
    insert into notifications (user_id, kind, body, link)
    values (new.user_id, 'room_plan', host_name(s.host) || ' invited you to a private voice room: "' || s.title || '"', '/rooms/upcoming/' || s.id);
  end if;
  return new;
end $$;
drop trigger if exists scheduled_room_invites_notify on scheduled_room_invites;
create trigger scheduled_room_invites_notify after insert on scheduled_room_invites for each row execute function notify_sroom_invite();

-- A new time re-arms the reminders; once started, the plan can't be edited.
create or replace function guard_sroom_edit() returns trigger
language plpgsql as $$
begin
  if old.room_id is not null or old.cancelled_at is not null then
    raise exception 'This room has already started or was cancelled';
  end if;
  if new.starts_at is distinct from old.starts_at then
    if new.starts_at < now() - interval '5 minutes' then raise exception 'Pick a time in the future'; end if;
    new.soon_sent := false; new.host_nudged := false;
  end if;
  return new;
end $$;
drop trigger if exists scheduled_rooms_guard on scheduled_rooms;
create trigger scheduled_rooms_guard before update on scheduled_rooms for each row
  when (current_setting('psy.system', true) is distinct from 'on') execute function guard_sroom_edit();

create or replace function notify_sroom_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare msg text;
begin
  if new.cancelled_at is not null and old.cancelled_at is null then
    msg := host_name(new.host) || ' cancelled the voice room "' || new.title || '"';
  elsif new.starts_at is distinct from old.starts_at and new.cancelled_at is null then
    msg := host_name(new.host) || ' changed the time of "' || new.title || '". Tap to see the new time';
  else
    return new;
  end if;
  insert into notifications (user_id, kind, body, link)
  select r.user_id, 'room_plan', msg, '/rooms/upcoming/' || new.id
    from scheduled_room_rsvps r
   where r.sroom_id = new.id and r.user_id <> new.host and not blocked_between(r.user_id, new.host);
  return new;
end $$;
drop trigger if exists scheduled_rooms_notify_change on scheduled_rooms;
create trigger scheduled_rooms_notify_change after update on scheduled_rooms for each row execute function notify_sroom_change();

-- The host starts the planned room: it becomes a normal live room, invitees are let in, and RSVPs hear it's live.
create or replace function start_scheduled_room(sid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s scheduled_rooms; rid uuid;
begin
  select * into s from scheduled_rooms where id = sid for update;
  if s.id is null or s.host <> auth.uid() then raise exception 'Only the host can start this room'; end if;
  if not is_active() then raise exception 'Your account is on hold'; end if;
  if s.cancelled_at is not null then raise exception 'This room was cancelled'; end if;
  if s.room_id is not null then
    if exists (select 1 from rooms where id = s.room_id and live) then return s.room_id; end if;
    raise exception 'This room has already ended';
  end if;

  insert into rooms (host, title, is_private, live) values (s.host, s.title, s.is_private, true) returning id into rid;
  insert into room_participants (room_id, user_id, role) values (rid, s.host, 'host');
  if s.is_private then
    insert into room_invites (room_id, user_id)
    select rid, u from (select user_id u from scheduled_room_invites where sroom_id = sid
                        union select user_id from scheduled_room_rsvps where sroom_id = sid) x
     where u <> s.host and not blocked_between(u, s.host)
    on conflict do nothing;
  end if;
  perform set_config('psy.system', 'on', true);
  update scheduled_rooms set room_id = rid where id = sid;
  perform set_config('psy.system', 'off', true);

  -- Everyone who RSVPed and wasn't already told by the room's own alerts.
  insert into notifications (user_id, kind, body, link)
  select r.user_id, 'room', '"' || s.title || '" is live now. Tap to join', '/rooms/' || rid
    from scheduled_room_rsvps r
   where r.sroom_id = sid and r.user_id <> s.host and not blocked_between(r.user_id, s.host)
     and not exists (select 1 from notifications n where n.user_id = r.user_id and n.link = '/rooms/' || rid);
  return rid;
end $$;
grant execute on function start_scheduled_room(uuid) to authenticated;

-- ---------- Timed reminders (run every minute by the database; the app also nudges it) ----------
create or replace function room_reminder_tick() returns int
language plpgsql security definer set search_path = public as $$
declare made int := 0; n int; cfg_url text; cfg_key text;
begin
  -- 15 minutes before: everyone who RSVPed, plus the host.
  with due as (
    update scheduled_rooms s set soon_sent = true
     where not s.soon_sent and s.cancelled_at is null and s.room_id is null
       and s.starts_at > now() and s.starts_at <= now() + interval '15 minutes'
    returning s.*
  ), people as (
    select d.id, d.title, d.starts_at, r.user_id, false as is_host from due d join scheduled_room_rsvps r on r.sroom_id = d.id
     where r.user_id <> d.host and not blocked_between(r.user_id, d.host)
    union all
    select d.id, d.title, d.starts_at, d.host, true from due d
  )
  insert into notifications (user_id, kind, body, link, actor)
  select user_id, 'room',
         case when is_host then 'Your voice room "' || title || '" starts in ' || greatest(1, ceil(extract(epoch from starts_at - now()) / 60))::int || ' min. Open it to start when ready'
              else '"' || title || '" starts in ' || greatest(1, ceil(extract(epoch from starts_at - now()) / 60))::int || ' min' end,
         '/rooms/upcoming/' || id, null
    from people;
  get diagnostics n = row_count; made := made + n;

  -- Start time reached and the host hasn't started: nudge the host once.
  with due as (
    update scheduled_rooms s set host_nudged = true
     where not s.host_nudged and s.cancelled_at is null and s.room_id is null
       and s.starts_at <= now() and s.starts_at > now() - interval '1 hour'
    returning s.*
  )
  insert into notifications (user_id, kind, body, link, actor)
  select d.host, 'room', 'It''s time to start "' || d.title || '". '
         || case (select count(*) from scheduled_room_rsvps r where r.sroom_id = d.id)
              when 0 then 'Open it to go live'
              when 1 then '1 person is waiting'
              else (select count(*) from scheduled_room_rsvps r where r.sroom_id = d.id) || ' people are waiting' end,
         '/rooms/upcoming/' || d.id, null
    from due d;
  get diagnostics n = row_count; made := made + n;

  -- Ask the app to send these as phone alerts too (needs the pg_net extension).
  if made > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select value into cfg_url from app_private where name = 'app_url';
    select value into cfg_key from app_private where name = 'reminder_key';
    begin
      perform net.http_post(url := rtrim(cfg_url, '/') || '/api/room-reminders',
                            body := jsonb_build_object('key', cfg_key),
                            headers := '{"Content-Type": "application/json"}'::jsonb);
    exception when others then null;
    end;
  end if;
  return made;
end $$;
grant execute on function room_reminder_tick() to authenticated;

-- The app's server calls this (with the secret key) to collect reminder alerts to push, once each.
create or replace function claim_reminder_pushes(k text) returns table (endpoint text, p256dh text, auth text, title text, body text, link text)
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> coalesce((select value from app_private where name = 'reminder_key'), '') then return; end if;
  return query
  with mine as (
    update notifications n set pushed = true
     where n.actor is null and n.kind = 'room' and not n.pushed and n.created_at > now() - interval '15 minutes'
       and n.link like '/rooms/upcoming/%'
    returning n.user_id, n.body, n.link
  )
  select s.endpoint, s.p256dh, s.auth, 'PsyHuddle'::text, mine.body, mine.link
    from mine join push_subscriptions s on s.user_id = mine.user_id;
end $$;
revoke execute on function claim_reminder_pushes(text) from public;
grant execute on function claim_reminder_pushes(text) to anon, authenticated;

-- Live updates for the upcoming list.
do $$ begin alter publication supabase_realtime add table scheduled_rooms; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table scheduled_room_rsvps; exception when others then null; end $$;

-- Run the reminders every minute. Both extensions are free on Supabase. If either can't be switched on,
-- in-app reminders still appear whenever someone opens the app; only the phone alerts need these.
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-room-reminders', '* * * * *', 'select public.room_reminder_tick()');
exception when others then raise notice 'Reminder schedule not set: %', sqlerrm; end $$;

-- If the site moves (for example to psyhuddle.vercel.app), point the reminders at it:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';


-- Fix pack 020: tester feedback form + admin usage dashboard. Safe to run more than once. Also appended to schema.sql.
--
-- 1. feedback: any member can send a problem report or idea (category, message, optional screenshot,
--    plus the page they were on and a short device summary). Members see only their own; admins see all
--    and can mark them seen or resolved. Deleted when the member deletes their account.
-- 2. activity_days: one row per member per day they opened the app (no times, no pages, nothing else),
--    used only to count daily active members. Rows older than 90 days are removed automatically.
-- 3. admin_usage(days): counts only, for the Admin tab. Never returns names, ids or any content.

-- ---------- 1. Feedback ----------
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  category text not null check (category in ('problem','idea','confusing','other')),
  message text not null check (char_length(message) between 5 and 4000),
  screenshot_path text check (screenshot_path is null or char_length(screenshot_path) <= 300),
  page text check (page is null or char_length(page) <= 300),
  device text check (device is null or char_length(device) <= 500),
  status text not null default 'new' check (status in ('new','seen','resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create index if not exists feedback_created_idx on feedback (created_at desc);
alter table feedback enable row level security;

drop policy if exists "send own" on feedback;
create policy "send own" on feedback for insert to authenticated
  with check (user_id = auth.uid() and status = 'new');
drop policy if exists "read own or admin" on feedback;
create policy "read own or admin" on feedback for select to authenticated
  using (user_id = auth.uid() or is_admin());
drop policy if exists "admin update" on feedback;
create policy "admin update" on feedback for update to authenticated using (is_admin()) with check (is_admin());
drop policy if exists "admin delete" on feedback;
create policy "admin delete" on feedback for delete to authenticated using (is_admin());

-- Admins may only change the status; stamp when it changed. Also caps sending at 20 a day per member.
create or replace function guard_feedback() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from feedback where user_id = new.user_id and created_at > now() - interval '1 day') >= 20 then
      raise exception 'You have sent a lot of feedback today. Please try again tomorrow.';
    end if;
    return new;
  end if;
  new.user_id := old.user_id; new.category := old.category; new.message := old.message;
  new.screenshot_path := old.screenshot_path; new.page := old.page; new.device := old.device;
  new.created_at := old.created_at; new.updated_at := now();
  return new;
end $$;
drop trigger if exists feedback_guard on feedback;
create trigger feedback_guard before insert or update on feedback for each row execute function guard_feedback();

-- Private bucket for screenshots: members upload into their own folder; only they and admins can view.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 5242880, array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "feedback upload own" on storage.objects;
create policy "feedback upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "feedback read own or admin" on storage.objects;
create policy "feedback read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'feedback' and ((storage.foldername(name))[1] = auth.uid()::text or is_admin()));
drop policy if exists "feedback delete admin" on storage.objects;
create policy "feedback delete admin" on storage.objects for delete to authenticated
  using (bucket_id = 'feedback' and is_admin());

-- ---------- 2. Daily active members ----------
create table if not exists activity_days (
  user_id uuid not null references profiles(id) on delete cascade,
  day date not null default (now() at time zone 'Asia/Kolkata')::date,
  primary key (user_id, day)
);
alter table activity_days enable row level security;
revoke all on activity_days from anon, authenticated;

-- The app already calls touch_presence() every minute while open; it now also ticks today's box.
create or replace function touch_presence() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  insert into presence (user_id, last_seen) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen = now();
  insert into activity_days (user_id, day) values (auth.uid(), (now() at time zone 'Asia/Kolkata')::date)
  on conflict do nothing;
end $$;
grant execute on function touch_presence() to authenticated;

-- ---------- 3. Usage counts for admins ----------
create or replace function admin_usage(days int default 30) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  n int := least(greatest(coalesce(days, 30), 1), 90);
  today date := (now() at time zone 'Asia/Kolkata')::date;
  since date := today - (n - 1);
  t0 timestamptz := (since::timestamp at time zone 'Asia/Kolkata');
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  delete from activity_days where day < today - 90;
  return jsonb_build_object(
    'days', n,
    'since', since,
    'totals', jsonb_build_object(
      'signups',   (select count(*) from profiles where created_at >= t0),
      'active',    (select count(distinct user_id) from activity_days where day >= since),
      'rooms',     (select count(*) from rooms where created_at >= t0),
      'posts',     (select count(*) from posts where created_at >= t0),
      'messages',  (select count(*) from messages where created_at >= t0),
      'referrals', (select count(*) from referrals where created_at >= t0),
      'members',   (select count(*) from profiles)
    ),
    'daily', (
      select jsonb_agg(jsonb_build_object(
        'day', d,
        'signups',   (select count(*) from profiles where (created_at at time zone 'Asia/Kolkata')::date = d),
        'active',    (select count(*) from activity_days a where a.day = d),
        'rooms',     (select count(*) from rooms where (created_at at time zone 'Asia/Kolkata')::date = d),
        'posts',     (select count(*) from posts where (created_at at time zone 'Asia/Kolkata')::date = d),
        'messages',  (select count(*) from messages where (created_at at time zone 'Asia/Kolkata')::date = d),
        'referrals', (select count(*) from referrals where (created_at at time zone 'Asia/Kolkata')::date = d)
      ) order by d)
      from generate_series(since, today, interval '1 day') g(dd), lateral (select dd::date as d) x
    )
  );
end $$;
revoke all on function admin_usage(int) from public, anon;
grant execute on function admin_usage(int) to authenticated;

-- Fix pack 021: tell authors when someone likes their post or marks it Helpful, and keep counts live. Safe to run more than once. Also appended to schema.sql.
--   * The post's author gets a notification (and a phone alert, if they turned alerts on).
--   * Never for your own post, never between members who blocked each other.
--   * Unliking and liking again within a day doesn't send a second alert for the same post.
--   * Likes, Helpful marks and comments are sent live, so open feeds update without a refresh.

create or replace function notify_post_reaction() returns trigger
language plpgsql security definer set search_path = public as $$
declare a uuid; snippet text; nm text; k text; lnk text; verb text;
begin
  select author, body into a, snippet from posts where id = new.post_id;
  if a is null or a = new.user_id or blocked_between(a, new.user_id) then return new; end if;
  if tg_table_name = 'post_helpful' then k := 'helpful'; verb := ' found your post helpful'; else k := 'like'; verb := ' liked your post'; end if;
  lnk := '/feed#' || new.post_id;
  -- One alert per person, post and kind per day, however often they toggle.
  if exists (select 1 from notifications where user_id = a and actor = new.user_id and kind = k and link = lnk
               and created_at > now() - interval '1 day') then return new; end if;
  select trim(coalesce(salutation || ' ', '') || full_name) into nm from profiles where id = new.user_id;
  snippet := regexp_replace(snippet, '\s+', ' ', 'g');
  insert into notifications (user_id, actor, kind, body, link)
    values (a, new.user_id, k, coalesce(nm, 'Someone') || verb || ': "' || left(snippet, 60) || case when length(snippet) > 60 then '…' else '' end || '"', lnk);
  return new;
end $$;

drop trigger if exists post_likes_notify on post_likes;
create trigger post_likes_notify after insert on post_likes for each row execute function notify_post_reaction();
drop trigger if exists post_helpful_notify on post_helpful;
create trigger post_helpful_notify after insert on post_helpful for each row execute function notify_post_reaction();

-- Finds earlier alerts quickly when checking for repeats.
create index if not exists notifications_actor_idx on notifications (actor, kind, link);

-- Live updates for reactions and comments (each table separately, so one already added doesn't stop the rest).
do $$ begin alter publication supabase_realtime add table post_likes; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table post_helpful; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table comments; exception when others then null; end $$;

-- Fix pack 022: the "Search people, topics" box. Safe to run more than once. Also appended to schema.sql.
--   * Finds members by name, username, headline, city, country, organisation (unless hidden), specialisations,
--     languages and the topics they mentor on.
--   * Never shows: yourself, accounts on hold or suspended, people who haven't finished sign-up,
--     or anyone you blocked or who blocked you. Phone numbers are never part of search.
--   * Posts, library links and events are searched by the app itself, under the rules those tables already have.
create or replace function search_people(q text, lim int default 20) returns setof profiles
language sql stable security definer set search_path = public as $$
  with t as (
    select s, '%' || replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
           replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pre
      from (select nullif(btrim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g')), '') as s) x
  )
  select p.* from profiles p, t
   where t.s is not null and auth.uid() is not null
     and p.id <> auth.uid()
     and p.status = 'active' and p.consent_at is not null
     and not blocked_between(auth.uid(), p.id)
     and (p.full_name ilike t.pat or p.username ilike t.pat or p.headline ilike t.pat
          or p.city ilike t.pat or p.country ilike t.pat
          or (not p.hide_organisation and p.organisation ilike t.pat)
          or exists (select 1 from unnest(p.specialisations) x where x ilike t.pat)
          or exists (select 1 from unnest(p.languages) x where x ilike t.pat)
          or exists (select 1 from mentor_offers m, unnest(m.topics) x where m.user_id = p.id and m.open and x ilike t.pat))
   order by (p.full_name ilike t.pre or p.username ilike t.pre) desc,
            (p.full_name ilike t.pat or p.username ilike t.pat) desc,
            p.full_name
   limit least(greatest(coalesce(lim, 20), 1), 50);
$$;
revoke all on function search_people(text, int) from public, anon;
grant execute on function search_people(text, int) to authenticated;

-- Fix pack 023: pilot cap and waiting list. Safe to run more than once. Also appended to schema.sql.
--   * New sign-ups are let in until the pilot holds 50 members (admins can change the number, or remove it).
--     After that, anyone who finishes setting up their profile lands on a waiting list instead of the feed.
--   * A member is counted once they finish setting up their profile, so people who start and give up
--     don't use a place. Accounts that already finished sign-up are never moved to the waiting list.
--   * Waiting-list members can't post, message, connect or join rooms (the same rules as an account on hold),
--     and don't show up in people lists or search.
--   * Admins see the waiting list (with each person's email, to contact them), let people in one by one or
--     in a batch, and change the cap. Each person let in gets a "You're in" notification.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- 1. A new account state. (Everything below that uses it is a plpgsql function, so it works in one run.)
alter type account_status add value if not exists 'waitlisted';

alter table profiles add column if not exists waitlisted_at timestamptz;

-- 2. The pilot cap: one row. cap = null means no limit.
create table if not exists pilot_settings (
  id boolean primary key default true check (id),
  cap int check (cap is null or cap > 0),
  updated_at timestamptz not null default now()
);
insert into pilot_settings (id, cap) values (true, 50) on conflict (id) do nothing;
alter table pilot_settings enable row level security;
revoke all on pilot_settings from anon, authenticated;

-- 3. When someone finishes setting up their profile and the pilot is full, put them on the waiting list.
--    Runs after profiles_username (triggers run in name order), so a member's own update can't undo it.
create or replace function pilot_waitlist_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare c int; used int;
begin
  if old.consent_at is null and new.consent_at is not null
     and new.status::text = 'active' and not new.is_admin then
    perform pg_advisory_xact_lock(hashtext('psy_pilot_cap'));  -- two sign-ups at once can't both take the last place
    select cap into c from pilot_settings where id;
    if c is not null then
      select count(*) into used from profiles
       where id <> new.id and consent_at is not null and status::text <> 'waitlisted';
      if used >= c then
        new.status := 'waitlisted';
        new.waitlisted_at := now();
        insert into notifications (user_id, kind, body, link, actor)
        select a.id, 'admin',
               trim(coalesce(new.salutation || ' ', '') || coalesce(nullif(new.full_name, ''), new.username)) || ' joined the waiting list',
               '/admin?tab=waitlist', new.id
          from profiles a where a.is_admin;
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_waitlist on profiles;
create trigger profiles_waitlist before update on profiles for each row execute function pilot_waitlist_check();

-- 4. Admin: cap, members counted and people waiting.
create or replace function pilot_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return jsonb_build_object(
    'cap', (select cap from pilot_settings where id),
    'members', (select count(*) from profiles where consent_at is not null and status::text <> 'waitlisted'),
    'waiting', (select count(*) from profiles where status::text = 'waitlisted'));
end $$;

-- 5. Admin: the waiting list, oldest first, with emails so the team can contact people.
create or replace function admin_waitlist()
returns table (id uuid, username text, salutation text, full_name text, headline text, role member_role,
               city text, country text, avatar_url text, email text, waitlisted_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
  select p.id, p.username, p.salutation, p.full_name, p.headline, p.role, p.city, p.country, p.avatar_url,
         u.email::text, coalesce(p.waitlisted_at, p.consent_at, p.created_at), p.created_at
    from profiles p left join auth.users u on u.id = p.id
   where p.status::text = 'waitlisted'
   order by coalesce(p.waitlisted_at, p.consent_at, p.created_at), p.created_at;
end $$;

-- 6. Admin: change the cap (null = no limit). Raising it does not let anyone in by itself.
create or replace function admin_set_pilot_cap(new_cap int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if new_cap is not null and new_cap < 1 then raise exception 'The cap must be at least 1'; end if;
  update pilot_settings set cap = new_cap, updated_at = now() where id;
end $$;

-- 7. Admin: let people in. Each one gets a notification (and a phone alert if they turned alerts on).
create or replace function admin_let_in(ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  with done as (
    update profiles set status = 'active', waitlisted_at = null, hold_reason = null
     where id = any(ids) and status::text = 'waitlisted'
    returning id
  ), sent as (
    insert into notifications (user_id, kind, body, link, actor)
    select id, 'admin', 'You''re in! Welcome to PsyHuddle. Tap to open your feed.', '/feed', auth.uid() from done
    returning 1
  )
  select count(*) into n from sent;
  return n;
end $$;

revoke all on function pilot_overview() from public, anon;
revoke all on function admin_waitlist() from public, anon;
revoke all on function admin_set_pilot_cap(int) from public, anon;
revoke all on function admin_let_in(uuid[]) from public, anon;
grant execute on function pilot_overview() to authenticated;
grant execute on function admin_waitlist() to authenticated;
grant execute on function admin_set_pilot_cap(int) to authenticated;
grant execute on function admin_let_in(uuid[]) to authenticated;


-- Fix pack 024: jobs board (openings in clinics, hospitals, schools, NGOs, universities and labs). Safe to run more than once. Also appended to schema.sql.
--   * Any active member can post an opening: role, organisation, where (on-site / hybrid / remote), type
--     (full-time, part-time, internship, research assistant ...), who it suits, pay, how to apply and a closing date.
--   * Members on hold or on the pilot waiting list can't post or report (is_active() is false for them).
--   * Blocking hides openings both ways.
--   * Anyone can report an opening (fake, asks applicants for money, ...). 3 open reports from members who joined
--     7+ days ago hide it until an admin keeps or removes it, and the poster is told.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists job_posts (
  id uuid primary key default gen_random_uuid(),
  poster uuid not null references profiles on delete cascade,
  title text not null check (length(trim(title)) between 3 and 120),           -- the role, e.g. "Clinical Psychologist"
  organisation text not null check (length(trim(organisation)) between 2 and 120),
  job_type text not null default 'full_time'
    check (job_type in ('full_time','part_time','contract','internship','research_assistant','fellowship','volunteer')),
  workplace text not null default 'on_site' check (workplace in ('on_site','hybrid','remote')),
  city text check (length(city) <= 80),
  country text check (length(country) <= 80),
  open_to text[] not null default '{}'                                           -- empty = anyone
    check (open_to <@ array['registered','unregistered','researcher','student']::text[]),
  experience text check (length(experience) <= 80),                              -- e.g. "Freshers welcome", "2+ years"
  qualifications text check (length(qualifications) <= 300),                    -- e.g. "M.Phil Clinical Psychology, RCI registered"
  pay text check (length(pay) <= 80),                                            -- e.g. "₹35,000-45,000 a month", "Unpaid, certificate given"
  description text not null check (length(trim(description)) between 20 and 4000),
  apply_how text not null default 'message' check (apply_how in ('message','link','email')),
  apply_link text check (apply_link is null or (length(apply_link) <= 300 and apply_link ~* '^https?://')),
  apply_email text check (apply_email is null or (length(apply_email) <= 200 and apply_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  closes_on date,
  open boolean not null default true,                                            -- the poster can mark it filled / closed
  hidden boolean not null default false,                                         -- hidden after reports, until an admin decides
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (apply_how <> 'link' or apply_link is not null),
  check (apply_how <> 'email' or apply_email is not null),
  check (workplace = 'remote' or coalesce(city, country) is not null)
);
create index if not exists job_posts_created_idx on job_posts (created_at desc);
create index if not exists job_posts_poster_idx on job_posts (poster);

create table if not exists job_reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references job_posts on delete cascade,
  reporter uuid not null references profiles on delete cascade,
  reason text not null check (length(reason) <= 80),
  note text check (length(note) <= 1000),
  status text not null default 'open' check (status in ('open','dismissed')),
  created_at timestamptz not null default now(),
  unique (job_id, reporter)
);

alter table job_posts enable row level security;
alter table job_reports enable row level security;
grant select, insert, delete on job_posts to authenticated;
grant select, insert, update on job_reports to authenticated;
revoke update on job_posts from authenticated;
grant update (title, organisation, job_type, workplace, city, country, open_to, experience, qualifications, pay, description,
              apply_how, apply_link, apply_email, closes_on, open, hidden) on job_posts to authenticated;  -- "hidden": only admins, see the guard below

-- Openings: hidden both ways between members who blocked each other. Reported-hidden ones show only to the poster and admins.
drop policy if exists "read" on job_posts;
create policy "read" on job_posts for select to authenticated using (
  not blocked_between(auth.uid(), poster) and (not hidden or poster = auth.uid() or is_admin()));
drop policy if exists "create" on job_posts;
create policy "create" on job_posts for insert to authenticated with check (poster = auth.uid() and is_active() and not hidden);
drop policy if exists "edit own" on job_posts;
create policy "edit own" on job_posts for update to authenticated using (poster = auth.uid() or is_admin()) with check (poster = auth.uid() or is_admin());
drop policy if exists "delete own" on job_posts;
create policy "delete own" on job_posts for delete to authenticated using (poster = auth.uid() or is_admin());

-- Only admins (or the report trigger) may flip "hidden"; posters editing their own opening keep whatever it was.
create or replace function guard_job_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.hidden is distinct from old.hidden and not is_admin() and current_setting('psy.system', true) is distinct from 'on' then
    new.hidden := old.hidden;
  end if;
  new.poster := old.poster;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists job_posts_guard on job_posts;
create trigger job_posts_guard before update on job_posts for each row execute function guard_job_update();

-- Reports: members see only their own; admins see all. You can't report your own opening.
drop policy if exists "read" on job_reports;
create policy "read" on job_reports for select to authenticated using (reporter = auth.uid() or is_admin());
drop policy if exists "report" on job_reports;
create policy "report" on job_reports for insert to authenticated with check (
  reporter = auth.uid() and is_active() and status = 'open'
  and exists (select 1 from job_posts j where j.id = job_id and j.poster <> auth.uid()));
drop policy if exists "admin decide" on job_reports;
create policy "admin decide" on job_reports for update to authenticated using (is_admin()) with check (is_admin());

-- 3 open reports from different members who joined 7+ days ago hide the opening, tell the poster and the admins.
create or replace function apply_job_report_hide() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int; j job_posts;
begin
  select count(distinct r.reporter) into n from job_reports r join profiles p on p.id = r.reporter
   where r.job_id = new.job_id and r.status = 'open' and p.created_at <= now() - interval '7 days';
  select * into j from job_posts where id = new.job_id;
  if n >= 3 and not j.hidden then
    perform set_config('psy.system', 'on', true);
    update job_posts set hidden = true where id = new.job_id;
    perform set_config('psy.system', 'off', true);
    insert into notifications (user_id, kind, body, link)
      values (j.poster, 'job', 'Your opening "' || j.title || '" is hidden after several reports. An admin will review it.', '/jobs/' || j.id);
    insert into notifications (user_id, kind, body, link)
      select a.id, 'admin', 'A job opening was hidden after 3 reports: "' || j.title || '"', '/jobs/' || j.id
        from profiles a where a.is_admin;
  end if;
  return new;
end $$;
drop trigger if exists job_reports_hide on job_reports;
create trigger job_reports_hide after insert on job_reports for each row execute function apply_job_report_hide();

-- Include openings in "Download my data" (same as fix 018, plus job_posts and job reports made).
create or replace function export_my_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d jsonb; extra jsonb;
begin
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'phone', (select to_jsonb(ph) from profile_phones ph where user_id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'topics_followed', (select coalesce(jsonb_agg(x), '[]') from topic_follows x where user_id = auth.uid()),
    'marked_helpful', (select coalesce(jsonb_agg(x), '[]') from post_helpful x where user_id = auth.uid()),
    'saved_posts', (select coalesce(jsonb_agg(x), '[]') from saved_posts x where user_id = auth.uid()),
    'job_posts', (select coalesce(jsonb_agg(x), '[]') from job_posts x where poster = auth.uid()),
    'job_reports_made', (select coalesce(jsonb_agg(x), '[]') from job_reports x where reporter = auth.uid()),
    'exported_at', now()
  ) into d;
  if to_regclass('public.mentor_offers') is not null then
    execute $q$ select jsonb_build_object(
      'mentor_offer', (select to_jsonb(o) from mentor_offers o where user_id = auth.uid()),
      'mentor_requests', (select coalesce(jsonb_agg(r), '[]') from mentor_requests r where auth.uid() in (mentee, mentor)),
      'research_posts', (select coalesce(jsonb_agg(r), '[]') from research_posts r where author = auth.uid())) $q$ into extra;
    d := d || extra;
  end if;
  return d;
end $$;

-- ===== 028 verified tick =====
-- Fix pack 028: verified tick. Safe to run more than once. Also appended to schema.sql.
--   * Adds profiles.verified_at / verified_by. A tick shows next to a member's name when verified_at is set.
--   * Only admins can give or remove the tick (Admin > Members > Verify). Members can't set it on themselves.
--   * If a verified member later changes their role, licence number or registration body, the tick is removed
--     automatically, because what the admin checked no longer matches the profile.
--   * The member gets a notification when they are verified.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists verified_at timestamptz;
alter table profiles add column if not exists verified_by uuid references profiles on delete set null;

create or replace function guard_verified() returns trigger
language plpgsql as $$
begin
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    -- members can't verify themselves
    new.verified_at := old.verified_at;
    new.verified_by := old.verified_by;
    -- changing what was checked clears the tick
    if new.role is distinct from old.role
       or new.licence_number is distinct from old.licence_number
       or new.licence_body is distinct from old.licence_body then
      new.verified_at := null;
      new.verified_by := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_verified on profiles;
create trigger profiles_verified before update on profiles for each row execute function guard_verified();

-- Admin action: give (on = true) or remove (on = false) the tick.
create or replace function set_verified(uid uuid, on_ boolean) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update profiles
     set verified_at = case when on_ then now() else null end,
         verified_by = case when on_ then auth.uid() else null end
   where id = uid
  returning verified_at into t;
  if on_ then
    insert into notifications (user_id, kind, body, link)
    select uid, 'admin', 'Your profile is now verified by PsyHuddle. A tick shows next to your name.', '/u/' || username
      from profiles where id = uid;
  end if;
  return t;
end $$;
revoke all on function set_verified(uuid, boolean) from public, anon;
grant execute on function set_verified(uuid, boolean) to authenticated;

-- Fix pack 029: the referral directory ("Find a psychologist" when sending a referral). Safe to run more than once.
-- Also appended to schema.sql.
--   * Lists registered psychologists who accept referrals, filtered by name/keyword, country, city, language,
--     specialisation and session mode (online = Online (video) or Phone, in_person = In-person or Home visits).
--   * Never shows: yourself, accounts on hold or suspended, people who haven't finished sign-up,
--     or anyone you blocked or who blocked you. Phone numbers live in a separate table and are never returned.
--   * Until this is run, the app falls back to a plain query with the same filters (but without the block check).
create or replace function find_referral_psychologists(
  q text default null, f_country text default null, f_city text default null,
  f_language text default null, f_specialty text default null, f_mode text default null, lim int default 30
) returns setof profiles
language sql stable security definer set search_path = public as $$
  with t as (
    select nullif(btrim(q), '') as s, nullif(btrim(f_country), '') as c, nullif(btrim(f_city), '') as ci,
           nullif(btrim(f_language), '') as l, nullif(btrim(f_specialty), '') as sp, nullif(btrim(f_mode), '') as m
  ), me as (select city from profiles where id = auth.uid())
  select p.* from profiles p, t
   where auth.uid() is not null
     and p.id <> auth.uid()
     and p.role = 'registered' and p.accepts_referrals
     and p.status = 'active' and p.consent_at is not null
     and not blocked_between(auth.uid(), p.id)
     and (t.s is null or p.full_name ilike '%' || t.s || '%' or p.headline ilike '%' || t.s || '%'
          or p.city ilike '%' || t.s || '%'
          or exists (select 1 from unnest(p.specialisations) x where x ilike '%' || t.s || '%'))
     and (t.c is null or p.country = t.c)
     and (t.ci is null or p.city ilike '%' || t.ci || '%')
     and (t.l is null or exists (select 1 from unnest(p.languages) x where lower(x) = lower(t.l)))
     and (t.sp is null or exists (select 1 from unnest(p.specialisations) x where lower(x) = lower(t.sp)))
     and (t.m is null
          or (t.m = 'online' and p.session_modes && array['Online (video)', 'Phone'])
          or (t.m = 'in_person' and p.session_modes && array['In-person', 'Home visits']))
   order by (p.city is not null and lower(p.city) = lower((select city from me))) desc,
            (cardinality(p.specialisations) > 0 and cardinality(p.languages) > 0) desc,
            p.full_name
   limit least(greatest(coalesce(lim, 30), 1), 50);
$$;
revoke all on function find_referral_psychologists(text, text, text, text, text, text, int) from public, anon;
grant execute on function find_referral_psychologists(text, text, text, text, text, text, int) to authenticated;


-- Fix pack 025: welcome checklist on Home for new members. Safe to run more than once. Also appended to schema.sql.
--   * profiles.first_room_at: when the member first joined (or hosted) a live room. Set automatically the first
--     time they enter any room, so "Join a room" stays ticked after they leave it.
--   * profiles.welcome_hidden_at: when the member closed the checklist, so it stays hidden on every device.
--   * Members who already hosted a room are ticked from their first room's start time.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists first_room_at timestamptz;
alter table profiles add column if not exists welcome_hidden_at timestamptz;

create or replace function mark_first_room() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update profiles set first_room_at = now() where id = new.user_id and first_room_at is null;
  return new;
end $$;
drop trigger if exists room_participants_first_room on room_participants;
create trigger room_participants_first_room after insert on room_participants for each row execute function mark_first_room();

update profiles p set first_room_at = r.first
  from (select host, min(created_at) as first from rooms group by host) r
 where r.host = p.id and p.first_room_at is null;

-- ============================================================
-- Fix pack 030: community guidelines + abusive language filter. Safe to run more than once. Also appended to schema.sql.
--   * profiles.guidelines_accepted_at: set when a member agrees to the Community guidelines (at sign-up, or once
--     for people who joined before the guidelines existed).
--   * A word list (moderation_terms) that admins can edit in Admin > Word filter. Each word either
--       - blocks: the post / comment / message is not saved and the member is asked to rephrase, or
--       - flags:  it is saved, but goes to Admin > Flagged for a person to keep or remove.
--     Matching is on whole words (so "Scunthorpe" or "assessment" never match), ignores case, l33t spelling
--     ("sh1t", "f@ck") and stretched letters ("fuuuuck"). A trailing * means "and any word starting with this".
--   * Clinical words are deliberately NOT on the list: suicide, self-harm, abuse, rape, sexual, kill, drugs,
--     porn, trauma and so on stay free to use, because psychologists discuss them every day.
--   * Covered: posts, comments, room chat, jobs, events, research board, library, scheduled rooms (block + flag);
--     private and group messages, group names, room titles, mentor requests and profiles (block only, so private
--     conversations are never copied to admins).
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists guidelines_accepted_at timestamptz;

create table if not exists moderation_terms (
  term text primary key check (length(term) between 2 and 60 and term = lower(term)),
  action text not null default 'block' check (action in ('block','flag')),
  note text,
  added_by uuid references profiles on delete set null,
  created_at timestamptz not null default now()
);
alter table moderation_terms enable row level security;
drop policy if exists "admin read" on moderation_terms;
create policy "admin read" on moderation_terms for select to authenticated using (is_admin());
drop policy if exists "admin add" on moderation_terms;
create policy "admin add" on moderation_terms for insert to authenticated with check (is_admin());
drop policy if exists "admin change" on moderation_terms;
create policy "admin change" on moderation_terms for update to authenticated using (is_admin());
drop policy if exists "admin remove" on moderation_terms;
create policy "admin remove" on moderation_terms for delete to authenticated using (is_admin());

create table if not exists moderation_flags (
  id uuid primary key default gen_random_uuid(),
  source text not null,                 -- post, comment, room_chat, job, event, research, resource, scheduled_room
  item_id uuid not null,
  author uuid references profiles on delete cascade,
  excerpt text not null default '',
  matched text[] not null default '{}',
  status text not null default 'open' check (status in ('open','kept','removed')),
  reviewed_by uuid references profiles on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists moderation_flags_open_idx on moderation_flags (status, created_at desc);
alter table moderation_flags enable row level security;
drop policy if exists "admin read" on moderation_flags;
create policy "admin read" on moderation_flags for select to authenticated using (is_admin());

-- Lower-case, undo l33t spelling (a ! counts as an i only between letters, so "Wow!" stays "wow"), squash stretched letters, and turn everything that isn't a letter into one space.
-- Keeps Latin letters and Devanagari (Hindi) so both scripts can be matched.
create or replace function moderation_normalise(t text) returns text
language sql immutable as $$
  select ' ' || btrim(regexp_replace(
           regexp_replace(translate(regexp_replace(lower(coalesce(t, '')), '([a-z])!(?=[a-z])', '\1i', 'g'),
                                       '@4$5103', 'aassioe'), '(.)\1{2,}', '\1', 'g'),
           '[^a-zऀ-ॿ]+', ' ', 'g')) || ' ';
$$;

-- Which listed words appear in a piece of text.
create or replace function moderation_match(t text) returns table (term text, action text)
language sql stable security definer set search_path = public as $$
  with x as (select moderation_normalise(t) as n)
  select m.term, m.action from moderation_terms m, x
  where case when right(m.term, 1) = '*'
             then position(' ' || btrim(moderation_normalise(rtrim(m.term, '*'))) in x.n) > 0
             else position(' ' || btrim(moderation_normalise(m.term)) || ' ' in x.n) > 0 end;
$$;
revoke all on function moderation_match(text) from public, anon;
grant execute on function moderation_match(text) to authenticated;

-- Trigger arguments: source name, author column, 'flag' or 'block_only', then the text columns to check.
create or replace function moderation_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  src text := tg_argv[0];
  who uuid := (to_jsonb(new) ->> tg_argv[1])::uuid;
  can_flag boolean := tg_argv[2] = 'flag';
  txt text := '';
  old_txt text := '';
  i int;
  blocked text[];
  flagged text[];
begin
  for i in 3 .. tg_nargs - 1 loop
    txt := txt || ' ' || coalesce(to_jsonb(new) ->> tg_argv[i], '');
    if tg_op = 'UPDATE' then old_txt := old_txt || ' ' || coalesce(to_jsonb(old) ->> tg_argv[i], ''); end if;
  end loop;
  if tg_op = 'UPDATE' and txt = old_txt then return new; end if;   -- the words didn't change (e.g. a status update)

  select array_agg(m.term) filter (where m.action = 'block'), array_agg(m.term) filter (where m.action = 'flag')
    into blocked, flagged from moderation_match(txt) m;

  if blocked is not null then
    raise exception 'PH_GUIDELINES: %', array_to_string(blocked, ', ')
      using errcode = 'P0001', hint = 'This goes against the PsyHuddle Community guidelines. Please rephrase it.';
  end if;

  if flagged is not null and can_flag
     and not exists (select 1 from moderation_flags f where f.item_id = new.id and f.status = 'open') then
    insert into moderation_flags (source, item_id, author, excerpt, matched)
      values (src, new.id, who, left(btrim(regexp_replace(txt, '\s+', ' ', 'g')), 400), flagged);
    insert into notifications (user_id, kind, body, link)
      select p.id, 'admin', 'The word filter flagged a ' || replace(src, '_', ' ') || ' for review', '/admin?tab=flagged'
      from profiles p where p.is_admin and p.id is distinct from who;
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    -- table,             source,           author,    mode,         columns
    ('posts',            'post',           'author',  'flag',       array['body']),
    ('comments',         'comment',        'author',  'flag',       array['body']),
    ('room_messages',    'room_chat',      'sender',  'flag',       array['body']),
    ('job_posts',        'job',            'poster',  'flag',       array['title','organisation','description','qualifications','experience','pay']),
    ('events',           'event',          'host',    'flag',       array['title','description','organiser']),
    ('research_posts',   'research',       'author',  'flag',       array['title','body']),
    ('resources',        'resource',       'author',  'flag',       array['title','description']),
    ('scheduled_rooms',  'scheduled_room', 'host',    'flag',       array['title','about']),
    ('messages',         'message',        'sender',  'block_only', array['body']),
    ('conversations',    'group',          'created_by', 'block_only', array['title']),
    ('rooms',            'room',           'host',    'block_only', array['title']),
    ('mentor_requests',  'mentor_request', 'mentee',  'block_only', array['message']),
    ('profiles',         'profile',        'id',      'block_only', array['full_name','username','headline','bio','organisation'])
  ) as t(tbl, src, author_col, mode, cols)
  loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;   -- feature not installed yet
    execute format('drop trigger if exists zz_word_filter on %I', r.tbl);
    -- Profiles are checked when edited (onboarding, Edit profile), not when the sign-up itself creates the row.
    execute format('create trigger zz_word_filter before %s on %I for each row execute function moderation_check(%L, %L, %L, %s)',
      case when r.tbl = 'profiles' then 'update' else 'insert or update' end, r.tbl, r.src, r.author_col, r.mode, (select string_agg(quote_literal(c), ', ') from unnest(r.cols) c));
  end loop;
end $$;

-- Admin decision on a flagged item: 'keep' leaves it up, 'remove' deletes it and tells the author.
create or replace function moderation_review(fid uuid, decision text) returns void
language plpgsql security definer set search_path = public as $$
declare f moderation_flags; tbl text; what text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if decision not in ('keep','remove') then raise exception 'Unknown decision'; end if;
  select * into f from moderation_flags where id = fid;
  if not found then raise exception 'Flag not found'; end if;
  update moderation_flags set status = case decision when 'keep' then 'kept' else 'removed' end,
         reviewed_by = auth.uid(), reviewed_at = now() where id = fid;
  if decision = 'remove' then
    tbl := case f.source when 'post' then 'posts' when 'comment' then 'comments' when 'room_chat' then 'room_messages'
             when 'job' then 'job_posts' when 'event' then 'events' when 'research' then 'research_posts'
             when 'resource' then 'resources' when 'scheduled_room' then 'scheduled_rooms' end;
    what := case f.source when 'room_chat' then 'room chat message' when 'job' then 'job opening'
              when 'research' then 'research post' when 'resource' then 'library item' when 'scheduled_room' then 'scheduled room'
              else f.source end;
    if tbl is not null then execute format('delete from %I where id = $1', tbl) using f.item_id; end if;
    if f.author is not null then
      insert into notifications (user_id, kind, body, link)
        values (f.author, 'admin', 'An admin removed your ' || what || ' because it went against the Community guidelines.', '/guidelines');
    end if;
    -- Close any other open flags on the same item.
    update moderation_flags set status = 'removed', reviewed_by = auth.uid(), reviewed_at = now()
      where item_id = f.item_id and status = 'open';
  end if;
end $$;
revoke all on function moderation_review(uuid, text) from public, anon;
grant execute on function moderation_review(uuid, text) to authenticated;

-- Starter word list. Admins can add or remove words in Admin > Word filter.
insert into moderation_terms (term, action, note) values
  -- English: blocked
  ('fuck*','block','profanity'), ('motherfuck*','block','profanity'), ('fck','block','profanity'), ('fcking','block','profanity'),
  ('fuk','block','profanity'), ('fuking','block','profanity'), ('fukin','block','profanity'), ('f ck*','block','profanity'),
  ('mofo','block','profanity'), ('cunt*','block','profanity'), ('cocksuck*','block','profanity'),
  ('bitch*','block','abuse'), ('son of a bitch','block','abuse'), ('bastard*','block','abuse'),
  ('asshole*','block','abuse'), ('arsehole*','block','abuse'), ('dickhead*','block','abuse'), ('wanker*','block','abuse'),
  ('twat','block','abuse'), ('twats','block','abuse'), ('whore*','block','abuse'), ('slut*','block','abuse'),
  ('nigger*','block','racist slur'), ('nigga','block','racist slur'), ('niggas','block','racist slur'),
  ('faggot*','block','homophobic slur'), ('fags','block','homophobic slur'),
  ('tranny','block','transphobic slur'), ('trannies','block','transphobic slur'), ('shemale*','block','transphobic slur'),
  -- English: flagged for a person to look at (can be used innocently or quoted)
  ('shit','flag','profanity'), ('shitty','flag','profanity'), ('bullshit','flag','profanity'), ('piss off','flag','abuse'),
  ('dick','flag','abuse'), ('fag','flag','homophobic slur, also UK slang for cigarette'), ('pussy','flag','abuse'), ('retard','flag','ableist slur'), ('retards','flag','ableist slur'),
  ('retarded','flag','ableist slur (outdated clinical term)'), ('spastic','flag','ableist slur'), ('spaz','flag','ableist slur'),
  ('chink','flag','racist slur'), ('paki','flag','racist slur'), ('dyke','flag','homophobic slur'),
  ('kill yourself','flag','threat'), ('kys','flag','threat'), ('go die','flag','threat'),
  ('i will kill you','flag','threat'), ('i ll kill you','flag','threat'),
  -- Hindi / Hinglish (Latin letters): blocked
  ('madarchod*','block','Hindi abuse'), ('maderchod*','block','Hindi abuse'), ('madharchod*','block','Hindi abuse'),
  ('maadarchod*','block','Hindi abuse'), ('madarjaat','block','Hindi abuse'),
  ('behenchod*','block','Hindi abuse'), ('bhenchod*','block','Hindi abuse'), ('benchod*','block','Hindi abuse'),
  ('behnchod*','block','Hindi abuse'), ('bahenchod*','block','Hindi abuse'), ('bhencho','block','Hindi abuse'),
  ('bhosdike','block','Hindi abuse'), ('bhosdika','block','Hindi abuse'), ('bhosdi','block','Hindi abuse'),
  ('bhosdiwale','block','Hindi abuse'), ('bhosadi*','block','Hindi abuse'), ('bhosda','block','Hindi abuse'),
  ('bhosri*','block','Hindi abuse'), ('bsdk','block','Hindi abuse'),
  ('chutiya*','block','Hindi abuse'), ('chutia*','block','Hindi abuse'), ('chootiya*','block','Hindi abuse'),
  ('chutiye','block','Hindi abuse'), ('choot','block','Hindi abuse'),
  ('gandu','block','Hindi abuse'), ('gaandu','block','Hindi abuse'), ('gaand','block','Hindi abuse'),
  ('lavda','block','Hindi abuse'),
  ('lawda','block','Hindi abuse'), ('lodu','block','Hindi abuse'), ('lavde','block','Hindi abuse'),
  ('randiya','block','Hindi abuse'), ('randwa','block','Hindi abuse'), ('raand','block','Hindi abuse'),
  ('chodu','block','Hindi abuse'), ('chudai','block','Hindi abuse'), ('chudwa*','block','Hindi abuse'),
  ('jhaat','block','Hindi abuse'), ('jhaatu','block','Hindi abuse'), ('jhatu','block','Hindi abuse'), ('jhantu','block','Hindi abuse'),
  ('bhadwa','block','Hindi abuse'), ('bhadwe','block','Hindi abuse'), ('bhadve','block','Hindi abuse'), ('bhadva','block','Hindi abuse'),
  ('chinal','block','Hindi abuse'),
  -- Hindi / Hinglish: flagged (milder, or also an ordinary word)
  ('harami','flag','Hindi abuse'), ('haramkhor','flag','Hindi abuse'), ('haramzada','flag','Hindi abuse'), ('haramzadi','flag','Hindi abuse'),
  ('kamina','flag','Hindi abuse'), ('kameena','flag','Hindi abuse'), ('kamini','flag','Hindi abuse'),
  ('kutiya','flag','Hindi abuse'), ('kuttiya','flag','Hindi abuse'), ('kutte','flag','Hindi abuse'),
  ('tatti','flag','Hindi abuse'), ('gand','flag','Hindi abuse'), ('chamar','flag','caste slur'), ('bhangi','flag','caste slur'),
  ('hijde','flag','transphobic slur'), ('katua','flag','communal slur'),
  -- also ordinary words or names (Lund University, Randi, Niki Lauda, "chod do", "chut gaya"), so only flagged
  ('lund','flag','Hindi abuse'), ('randi','flag','Hindi abuse'), ('lauda','flag','Hindi abuse'), ('chod','flag','Hindi abuse'), ('chut','flag','Hindi abuse'),
  -- Hindi in Devanagari: blocked
  ('मादरचोद*','block','Hindi abuse'), ('बहनचोद*','block','Hindi abuse'),
  ('भेनचोद*','block','Hindi abuse'), ('चूतिया','block','Hindi abuse'), ('चुतिया','block','Hindi abuse'),
  ('चूतिये','block','Hindi abuse'), ('भोसड़ीके','block','Hindi abuse'), ('भोसडीके','block','Hindi abuse'), ('भोसड़ी','block','Hindi abuse'),
  ('गांडू','block','Hindi abuse'), ('गाण्डू','block','Hindi abuse'), ('लौड़ा','block','Hindi abuse'), ('लौडा','block','Hindi abuse'),
  ('लंड','block','Hindi abuse'), ('रंडी','block','Hindi abuse'), ('भड़वा','block','Hindi abuse'), ('भडवा','block','Hindi abuse'),
  -- Hindi in Devanagari: flagged
  ('हरामी','flag','Hindi abuse'), ('हरामजादा','flag','Hindi abuse'), ('हरामज़ादा','flag','Hindi abuse'), ('कमीना','flag','Hindi abuse'),
  ('कुतिया','flag','Hindi abuse'), ('कुत्तिया','flag','Hindi abuse')
on conflict (term) do nothing;

-- Fix pack 027: weekly email digest. Safe to run more than once. Also appended to schema.sql.
--   * Every Monday morning (India time) each member gets one email: new posts in the topics they follow
--     (or the week's most liked posts if they follow none), upcoming rooms, events and new job openings.
--   * Nothing new that week = no email.
--   * Members turn it off in Settings, or with the unsubscribe link at the bottom of every email.
--   * Only active members who finished sign-up get it (not on hold, not on the waiting list).
--     Blocking works both ways here too: you never see posts, rooms, events or jobs from someone you blocked.
--   * The database's timer (pg_cron + pg_net, switched on in 019) asks the app to send the emails in small
--     batches, so the free Gmail sender stays well under its daily limit.
-- Needs two settings in Vercel (Project -> Settings -> Environment Variables), then a redeploy:
--   SMTP_USER = the Gmail address that sends the sign-up codes,  SMTP_PASS = its Google app password.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists email_digest boolean not null default true;

-- Private per-member state: the unsubscribe code and which week was last sent. Only the database reads it.
create table if not exists email_digest_state (
  user_id uuid primary key references profiles on delete cascade,
  unsub_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  last_week date,                 -- Monday of the last week a digest was handled for this member
  last_sample_at timestamptz      -- last "email me a sample" from Settings (once every 10 minutes)
);
alter table email_digest_state enable row level security;
revoke all on email_digest_state from anon, authenticated;

create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('digest_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psyhuddle.com') on conflict do nothing;

-- One member's digest content as JSON (posts, rooms, events, jobs). Empty lists when nothing is new.
create or replace function digest_content(uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare follows text[]; ps jsonb; rs jsonb; es jsonb; js jsonb; post_total int;
begin
  select coalesce(array_agg(topic), '{}') into follows from topic_follows where user_id = uid;

  with cand as (
    select p.id, p.body, p.topic, p.created_at, p.author,
           (select count(*) from post_likes l where l.post_id = p.id) as likes,
           (select count(*) from post_helpful h where h.post_id = p.id) as helpful,
           (select count(*) from comments c where c.post_id = p.id) as comments
      from posts p join profiles a on a.id = p.author
     where p.created_at > now() - interval '7 days'
       and p.author <> uid and a.status = 'active'
       and (cardinality(follows) = 0 or p.topic = any(follows))
       and not blocked_between(p.author, uid)
  )
  select (select count(*) from cand),
         coalesce(jsonb_agg(x order by x.score desc, x.created_at desc), '[]')
    into post_total, ps
    from (select c.id, left(regexp_replace(c.body, '\s+', ' ', 'g'), 220) as body,
                 length(c.body) > 220 as more, c.created_at, c.likes, c.helpful, c.comments,
                 c.likes + 2 * c.helpful + c.comments as score,
                 coalesce(t.name, 'General') as topic,
                 trim(coalesce(a.salutation || ' ', '') || a.full_name) as author, a.role::text as role
            from cand c join profiles a on a.id = c.author left join topics t on t.slug = c.topic
           order by c.likes + 2 * c.helpful + c.comments desc, c.created_at desc limit 5) x;

  select coalesce(jsonb_agg(x order by x.starts_at), '[]') into rs from (
    select s.id, s.title, s.starts_at, s.duration_min, s.is_private,
           trim(coalesce(h.salutation || ' ', '') || h.full_name) as host,
           (select count(*) from scheduled_room_rsvps r where r.sroom_id = s.id) as going
      from scheduled_rooms s join profiles h on h.id = s.host
     where s.cancelled_at is null and s.room_id is null
       and s.starts_at between now() + interval '1 hour' and now() + interval '8 days'
       and h.status = 'active' and not blocked_between(s.host, uid)
       and (not s.is_private or s.host = uid or exists (select 1 from scheduled_room_invites i where i.sroom_id = s.id and i.user_id = uid))
     order by s.starts_at limit 4) x;

  select coalesce(jsonb_agg(x order by x.starts_at), '[]') into es from (
    select e.id, e.title, e.kind, e.starts_at, e.time_zone, e.format, e.city, e.is_free, e.organiser
      from events e join profiles h on h.id = e.host
     where not e.hidden and e.starts_at between now() + interval '1 hour' and now() + interval '15 days'
       and h.status = 'active' and not blocked_between(e.host, uid)
     order by e.starts_at limit 3) x;

  select coalesce(jsonb_agg(x order by x.created_at desc), '[]') into js from (
    select j.id, j.title, j.organisation, j.job_type, j.workplace, j.city, j.country, j.created_at
      from job_posts j join profiles h on h.id = j.poster
     where j.open and not j.hidden and j.created_at > now() - interval '7 days'
       and (j.closes_on is null or j.closes_on >= current_date)
       and j.poster <> uid and h.status = 'active' and not blocked_between(j.poster, uid)
     order by j.created_at desc limit 4) x;

  return jsonb_build_object('posts', ps, 'post_total', post_total, 'follows_topics', cardinality(follows) > 0,
                            'rooms', rs, 'events', es, 'jobs', js);
end $$;
revoke execute on function digest_content(uuid) from public, anon, authenticated;

-- The app's server calls this (with the secret key) to collect the next batch of digests to send.
-- Each member is handed out once a week; if sending fails the app calls digest_send_failed to retry later.
create or replace function claim_email_digests(k text, lim int default 20)
returns table (user_id uuid, email text, name text, unsub_token text, content jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare wk date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date; r record; c jsonb;
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  for r in
    select p.id, u.email, coalesce(nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''), p.username) as nm
      from profiles p join auth.users u on u.id = p.id
      left join email_digest_state s on s.user_id = p.id
     where p.email_digest and p.status = 'active' and p.consent_at is not null
       and u.email is not null and u.email like '%@%'
       and (s.last_week is null or s.last_week < wk)
     order by p.created_at
     limit least(greatest(coalesce(lim, 20), 1), 50)
     for update of p skip locked
  loop
    insert into email_digest_state (user_id, last_week) values (r.id, wk)
      on conflict on constraint email_digest_state_pkey do update set last_week = excluded.last_week;
    c := digest_content(r.id);
    -- Nothing new this week: skip quietly.
    if jsonb_array_length(c->'posts') + jsonb_array_length(c->'rooms') + jsonb_array_length(c->'events') + jsonb_array_length(c->'jobs') = 0 then
      continue;
    end if;
    user_id := r.id; email := r.email; name := r.nm; content := c;
    select s.unsub_token into unsub_token from email_digest_state s where s.user_id = r.id;
    return next;
  end loop;
end $$;
revoke execute on function claim_email_digests(text, int) from public;
grant execute on function claim_email_digests(text, int) to anon, authenticated;

create or replace function digest_send_failed(k text, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  update email_digest_state set last_week = null where user_id = uid;
end $$;
revoke execute on function digest_send_failed(text, uuid) from public;
grant execute on function digest_send_failed(text, uuid) to anon, authenticated;

-- "Email me a sample now" in Settings: the signed-in member's own digest, at most once every 10 minutes.
create or replace function my_digest_sample() returns table (email text, name text, unsub_token text, content jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare uid uuid := auth.uid(); last timestamptz;
begin
  if uid is null or not is_active() then raise exception 'Only active members can get the digest.'; end if;
  insert into email_digest_state (user_id) values (uid) on conflict on constraint email_digest_state_pkey do nothing;
  select s.last_sample_at into last from email_digest_state s where s.user_id = uid for update;
  if last is not null and last > now() - interval '10 minutes' then
    raise exception 'A sample was sent a few minutes ago. Please check your inbox (and spam folder).';
  end if;
  update email_digest_state s set last_sample_at = now() where s.user_id = uid;
  return query
    select u.email::text, coalesce(nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''), p.username),
           s.unsub_token, digest_content(uid)
      from profiles p join auth.users u on u.id = p.id join email_digest_state s on s.user_id = p.id
     where p.id = uid;
end $$;
revoke execute on function my_digest_sample() from public, anon;
grant execute on function my_digest_sample() to authenticated;

-- Unsubscribe link (works without signing in). sub = false turns the digest off, true turns it back on.
-- Returns the member's first name for the page, or null for an unknown link.
create or replace function digest_set_by_token(t text, sub boolean) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid; nm text;
begin
  if t is null or length(t) < 20 then return null; end if;
  select user_id into uid from email_digest_state where unsub_token = t;
  if uid is null then return null; end if;
  update profiles set email_digest = coalesce(sub, false) where id = uid returning coalesce(nullif(split_part(full_name, ' ', 1), ''), username) into nm;
  return nm;
end $$;
revoke execute on function digest_set_by_token(text, boolean) from public;
grant execute on function digest_set_by_token(text, boolean) to anon, authenticated;

-- The timer: on Monday mornings, while anyone is still due this week, ask the app to send a batch.
create or replace function email_digest_tick() returns int
language plpgsql security definer set search_path = public as $$
declare wk date := date_trunc('week', now() at time zone 'Asia/Kolkata')::date; due int; cfg_url text; cfg_key text;
begin
  select count(*) into due
    from profiles p left join email_digest_state s on s.user_id = p.id
   where p.email_digest and p.status = 'active' and p.consent_at is not null
     and (s.last_week is null or s.last_week < wk);
  if due > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select value into cfg_url from app_private where name = 'app_url';
    select value into cfg_key from app_private where name = 'digest_key';
    begin
      perform net.http_post(url := rtrim(cfg_url, '/') || '/api/email-digest',
                            body := jsonb_build_object('key', cfg_key),
                            headers := '{"Content-Type": "application/json"}'::jsonb,
                            timeout_milliseconds := 60000);
    exception when others then null;
    end;
  end if;
  return due;
end $$;
revoke execute on function email_digest_tick() from public, anon, authenticated;

-- Every 10 minutes on Mondays from 9:30 AM to 2:50 PM India time (04:00-09:50 UTC). Each run sends up to 20,
-- so 50 members are done in the first half hour, and Gmail's ~500 a day limit is never near.
do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-email-digest', '*/10 4-9 * * 1', 'select public.email_digest_tick()');
exception when others then raise notice 'Digest schedule not set: %', sqlerrm; end $$;

-- The digest links and the timer use app_url. If the site has moved, point them at it:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';
-- To stop the weekly digest for everyone:   select cron.unschedule('psyhuddle-email-digest');

-- Fix pack 031: team titles and the gold team tick. Safe to run more than once. Also appended to schema.sql.
--   * Adds profiles.team_title (for example "Founder and CEO" or "Co-Founder").
--   * When a member has a team title, the app shows it as a gold team badge in place of their role badge,
--     and their verified tick shows in gold instead of green.
--   * The member's real role (registered / unregistered / researcher / student) is NOT changed, so referrals,
--     the referral directory and everything else keep working exactly as before.
--   * Only admins can set or clear a team title (Admin > Members > Team title). Members can't set it on themselves.
--   * At the end it gives the three PsyHuddle team accounts their titles and the tick.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists team_title text;
alter table profiles drop constraint if exists profiles_team_title_len;
alter table profiles add constraint profiles_team_title_len check (team_title is null or char_length(team_title) between 1 and 40);

create or replace function guard_team_title() returns trigger
language plpgsql as $$
begin
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    new.team_title := old.team_title;  -- members can't give themselves a team title
  end if;
  return new;
end $$;
drop trigger if exists profiles_team_title on profiles;
create trigger profiles_team_title before update on profiles for each row execute function guard_team_title();

-- Admin action: set a team title, or clear it with null / an empty string.
create or replace function set_team_title(uid uuid, title text) returns text
language plpgsql security definer set search_path = public as $$
declare t text := nullif(btrim(coalesce(title, '')), '');
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update profiles set team_title = t where id = uid;
  return t;
end $$;
revoke all on function set_team_title(uuid, text) from public, anon;
grant execute on function set_team_title(uuid, text) to authenticated;

-- The PsyHuddle team. Titles plus the verified tick (kept if they already have one).
update profiles p
   set team_title = v.title,
       verified_at = coalesce(p.verified_at, now())
  from (values ('meetvishnumn', 'Founder and CEO'),
               ('madhavanb03', 'Co-Founder'),
               ('neerajgurjar021', 'Co-Founder')) as v(username, title)
 where lower(p.username) = v.username;

-- Shows what was set. If a username is missing here, that account doesn't exist yet (or uses a different username):
-- set it later from Admin > Members.
select username, team_title, verified_at is not null as has_tick, role
  from profiles where team_title is not null order by username;

-- ===== 032 polls =====
-- Fix pack 032: polls in feed posts. Safe to run more than once. Also appended to schema.sql.
--   * A post can carry a poll: 2 to 4 choices (up to 80 characters each) that stays open for 1, 3, 7 or 14 days.
--   * Votes are anonymous: members only ever see the totals and their own choice. Nobody, not even the author or
--     an admin in the app, can see who voted for what.
--   * One vote per member. You can change or take back your vote while the poll is open. The author can end it early.
--   * Choices can't be edited once posted (that would change what people voted for). Deleting the post deletes the poll.
--   * Blocks apply: you can't see or vote in a poll by someone you blocked (or who blocked you).
--   * Word filter (030): a blocked word in a choice stops the post; a flagged word sends the whole post to Admin > Flagged.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table posts add column if not exists poll_closes_at timestamptz;

create table if not exists poll_options (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  position smallint not null check (position between 1 and 4),
  label text not null check (length(btrim(label)) between 1 and 80),
  votes int not null default 0,
  unique (post_id, position)
);

create table if not exists poll_votes (
  post_id uuid not null references posts on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  option_id uuid not null references poll_options on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists poll_votes_option_idx on poll_votes (option_id);

alter table poll_options enable row level security;
drop policy if exists "read" on poll_options;
create policy "read" on poll_options for select to authenticated using (
  exists (select 1 from posts p where p.id = post_id and not blocked_between(auth.uid(), p.author)));
revoke all on poll_options from anon, authenticated;
grant select on poll_options to authenticated;

-- You only ever see your own vote. Votes are written through poll_vote() below, never directly.
alter table poll_votes enable row level security;
drop policy if exists "read own" on poll_votes;
create policy "read own" on poll_votes for select to authenticated using (user_id = auth.uid());
revoke all on poll_votes from anon, authenticated;
grant select on poll_votes to authenticated;

-- Note: members can't move a poll's closing time themselves, because only body and topic are editable on posts.

-- Recount one poll's totals from the votes table, so the numbers can never drift.
create or replace function poll_recount(pid uuid) returns void
language sql security definer set search_path = public as $$
  update poll_options o set votes = (select count(*) from poll_votes v where v.option_id = o.id) where o.post_id = pid;
$$;
revoke all on function poll_recount(uuid) from public, anon, authenticated;

-- Create a post with a poll in one step. Returns the new post's id.
create or replace function create_poll_post(p_body text, p_topic text, p_options text[], p_days int) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  opts text[];
  pid uuid;
  i int;
  blocked text[];
  flagged text[];
begin
  if me is null or not is_active() then raise exception 'PH_POLL: Your account can''t post right now' using errcode = '42501'; end if;
  select array_agg(btrim(regexp_replace(o, '\s+', ' ', 'g')) order by n) into opts
    from unnest(p_options) with ordinality as t(o, n) where btrim(coalesce(o, '')) <> '';
  if coalesce(array_length(opts, 1), 0) not between 2 and 4 then raise exception 'PH_POLL: A poll needs 2 to 4 choices'; end if;
  if (select count(distinct lower(x)) from unnest(opts) x) <> array_length(opts, 1) then raise exception 'PH_POLL: Each poll choice must be different'; end if;
  if exists (select 1 from unnest(opts) x where length(x) > 80) then raise exception 'PH_POLL: Poll choices can be up to 80 characters'; end if;
  if p_days not in (1, 3, 7, 14) then raise exception 'PH_POLL: A poll can run for 1, 3, 7 or 14 days'; end if;

  -- Word filter on the choices (the post text itself is checked by the posts trigger from fix 030).
  if to_regprocedure('moderation_match(text)') is not null then
    select array_agg(m.term) filter (where m.action = 'block'), array_agg(m.term) filter (where m.action = 'flag')
      into blocked, flagged from moderation_match(array_to_string(opts, ' | ')) m;
    if blocked is not null then
      raise exception 'PH_GUIDELINES: %', array_to_string(blocked, ', ')
        using errcode = 'P0001', hint = 'This goes against the PsyHuddle Community guidelines. Please rephrase it.';
    end if;
  end if;

  insert into posts (author, body, topic, poll_closes_at)
    values (me, btrim(p_body), coalesce(nullif(p_topic, ''), 'general'), now() + make_interval(days => p_days))
    returning id into pid;
  for i in 1 .. array_length(opts, 1) loop
    insert into poll_options (post_id, position, label) values (pid, i, opts[i]);
  end loop;

  if flagged is not null and not exists (select 1 from moderation_flags f where f.item_id = pid and f.status = 'open') then
    insert into moderation_flags (source, item_id, author, excerpt, matched)
      values ('post', pid, me, left(btrim(p_body) || ' | Poll: ' || array_to_string(opts, ' / '), 400), flagged);
    insert into notifications (user_id, kind, body, link)
      select p.id, 'admin', 'The word filter flagged a post for review', '/admin?tab=flagged'
      from profiles p where p.is_admin and p.id <> me;
  end if;
  return pid;
end $$;
revoke all on function create_poll_post(text, text, text[], int) from public, anon;
grant execute on function create_poll_post(text, text, text[], int) to authenticated;

-- Vote for a choice, or change your vote. Pass null as the choice to take your vote back.
create or replace function poll_vote(p_post uuid, p_option uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); p posts;
begin
  if me is null or not is_active() then raise exception 'PH_POLL: Your account can''t vote right now' using errcode = '42501'; end if;
  select * into p from posts where id = p_post;
  if not found or blocked_between(me, p.author) then raise exception 'PH_POLL: This poll isn''t available'; end if;
  if p.poll_closes_at is null then raise exception 'PH_POLL: This post has no poll'; end if;
  if p.poll_closes_at <= now() then raise exception 'PH_POLL: This poll has closed'; end if;
  if p_option is null then
    delete from poll_votes where post_id = p_post and user_id = me;
  else
    if not exists (select 1 from poll_options where id = p_option and post_id = p_post) then raise exception 'PH_POLL: That choice isn''t in this poll'; end if;
    insert into poll_votes (post_id, user_id, option_id) values (p_post, me, p_option)
      on conflict (post_id, user_id) do update set option_id = excluded.option_id, created_at = now();
  end if;
  perform poll_recount(p_post);
end $$;
revoke all on function poll_vote(uuid, uuid) from public, anon;
grant execute on function poll_vote(uuid, uuid) to authenticated;

-- The author (or an admin) ends a poll now. Votes stay; totals are final.
create or replace function poll_end(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update posts set poll_closes_at = now()
    where id = p_post and poll_closes_at > now() and (author = auth.uid() or is_admin());
end $$;
revoke all on function poll_end(uuid) from public, anon;
grant execute on function poll_end(uuid) to authenticated;

-- Totals update live on open feeds.
do $$ begin alter publication supabase_realtime add table poll_options; exception when others then null; end $$;

-- Fix pack 033: private wellbeing check-in. Safe to run more than once. Also appended to schema.sql.
--
-- An optional, once-a-week "How are you doing?" card on Home that points members to peer support and
-- helplines. It is not a clinical tool and gives no scores or diagnoses.
--
-- PRIVACY: both tables can only be read or changed by the member themselves. There is deliberately NO
-- is_admin() clause, no admin function, and nothing here feeds the usage dashboard, the digest or any
-- notification. Rows are removed with the account (on delete cascade) and check-ins older than a year
-- are removed automatically. Members can download them (Settings > Download my data) or clear them.
--
-- 1. wellbeing_prefs: whether the weekly card shows, and "not this week" snoozes. No row = on.
-- 2. wellbeing_checkins: one of five plain answers and a date. No free text is stored.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists wellbeing_prefs (
  user_id uuid primary key references profiles(id) on delete cascade,
  prompts_on boolean not null default true,
  snoozed_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table wellbeing_prefs enable row level security;

drop policy if exists "own prefs read" on wellbeing_prefs;
create policy "own prefs read" on wellbeing_prefs for select to authenticated using (user_id = auth.uid());
drop policy if exists "own prefs insert" on wellbeing_prefs;
create policy "own prefs insert" on wellbeing_prefs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own prefs update" on wellbeing_prefs;
create policy "own prefs update" on wellbeing_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "own prefs delete" on wellbeing_prefs;
create policy "own prefs delete" on wellbeing_prefs for delete to authenticated using (user_id = auth.uid());

create table if not exists wellbeing_checkins (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  feeling text not null check (feeling in ('good','okay','stretched','low','struggling')),
  created_at timestamptz not null default now()
);
create index if not exists wellbeing_checkins_user_idx on wellbeing_checkins (user_id, created_at desc);
alter table wellbeing_checkins enable row level security;

drop policy if exists "own checkins read" on wellbeing_checkins;
create policy "own checkins read" on wellbeing_checkins for select to authenticated using (user_id = auth.uid());
drop policy if exists "own checkins insert" on wellbeing_checkins;
create policy "own checkins insert" on wellbeing_checkins for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "own checkins delete" on wellbeing_checkins;
create policy "own checkins delete" on wellbeing_checkins for delete to authenticated using (user_id = auth.uid());
-- No update policy: an answer is kept as given (or deleted).

-- On each new check-in: stamp the time, cap at 10 a day, and drop that member's check-ins older than a year.
create or replace function guard_wellbeing_checkin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from wellbeing_checkins where user_id = new.user_id and created_at > now() - interval '1 day') >= 10 then
    raise exception 'You have checked in a lot today. Try again tomorrow.';
  end if;
  delete from wellbeing_checkins where user_id = new.user_id and created_at < now() - interval '365 days';
  return new;
end $$;
drop trigger if exists wellbeing_checkins_guard on wellbeing_checkins;
create trigger wellbeing_checkins_guard before insert on wellbeing_checkins for each row execute function guard_wellbeing_checkin();

create or replace function touch_wellbeing_prefs() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists wellbeing_prefs_touch on wellbeing_prefs;
create trigger wellbeing_prefs_touch before insert or update on wellbeing_prefs for each row execute function touch_wellbeing_prefs();

grant select, insert, update, delete on wellbeing_prefs to authenticated;
grant select, insert, delete on wellbeing_checkins to authenticated;
revoke all on wellbeing_prefs, wellbeing_checkins from anon;

-- Fix pack 034: referral follow-through. Safe to run more than once. Also appended to schema.sql.
--   * The psychologist who receives a referral accepts or declines it. A decline carries a short reason picked
--     from a list (not taking new clients, outside my area, and so on) and an optional note. An accept can carry
--     an optional note to the referrer too.
--   * The referrer is notified with the outcome, including the decline reason.
--   * Once a referral is accepted (or completed), the referrer can send one short thank-you note back. The
--     psychologist is notified and sees it on the referral.
--   * The referrer can withdraw a referral that hasn't been answered yet. The psychologist is told.
--   * Every change goes through rules in the database: only the psychologist can accept / decline / complete,
--     only the referrer can thank or withdraw, statuses only move forward (sent -> accepted -> completed,
--     sent -> declined, sent -> withdrawn), and notes are kept short (300 characters).
--   * No new client details: notes are about the referral, never about who the client is. The app says so.
--   * If the word filter (030) is installed, referral texts are checked against its "block" words too. If you run
--     030 later, run this file again afterwards to switch that on.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table referrals add column if not exists decline_reason text;
alter table referrals add column if not exists thanks_note text;
alter table referrals add column if not exists thanked_at timestamptz;
alter table referrals add column if not exists withdrawn_at timestamptz;

alter table referrals drop constraint if exists referrals_status_check;
alter table referrals add constraint referrals_status_check check (status in ('sent','accepted','declined','completed','withdrawn'));
alter table referrals drop constraint if exists referrals_decline_reason_check;
alter table referrals add constraint referrals_decline_reason_check check (decline_reason is null or decline_reason in
  ('not_taking_clients','outside_expertise','location_or_mode','language','other'));
alter table referrals drop constraint if exists referrals_note_length_check;
alter table referrals add constraint referrals_note_length_check
  check (coalesce(length(response_note), 0) <= 300 and coalesce(length(thanks_note), 0) <= 300);

-- Guards every update, whether it comes from the functions below or straight from the app.
create or replace function referral_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return new; end if;   -- SQL editor / admin maintenance

  if new.status is distinct from old.status then
    if new.status = 'withdrawn' then
      if me <> old.sender then raise exception 'Only the person who sent this referral can withdraw it'; end if;
      if old.status <> 'sent' then raise exception 'This referral has already been answered, so it can''t be withdrawn'; end if;
      new.withdrawn_at := now();
    else
      if me <> old.recipient then raise exception 'Only the psychologist who received this referral can answer it'; end if;
      if not ((old.status = 'sent' and new.status in ('accepted','declined')) or (old.status = 'accepted' and new.status = 'completed')) then
        raise exception 'This referral is already %', old.status;
      end if;
      new.responded_at := now();
      if new.status = 'declined' then new.decline_reason := coalesce(new.decline_reason, 'other');
      else new.decline_reason := old.decline_reason; end if;
    end if;
  elsif new.decline_reason is distinct from old.decline_reason then
    raise exception 'The decline reason can only be set when declining';
  end if;

  if new.response_note is distinct from old.response_note and me <> old.recipient then
    raise exception 'Only the psychologist can write the reply note';
  end if;

  if new.thanks_note is distinct from old.thanks_note then
    if me <> old.sender then raise exception 'Only the person who sent this referral can thank for it'; end if;
    if old.thanks_note is not null then raise exception 'You''ve already sent a thank-you for this referral'; end if;
    if new.status not in ('accepted','completed') then raise exception 'You can say thanks once the referral is accepted'; end if;
    if btrim(coalesce(new.thanks_note, '')) = '' then raise exception 'Write a short thank-you first'; end if;
    new.thanks_note := btrim(new.thanks_note);
    new.thanked_at := now();
  end if;

  new.response_note := nullif(btrim(coalesce(new.response_note, '')), '');
  return new;
end $$;
drop trigger if exists referrals_guard on referrals;
create trigger referrals_guard before update on referrals for each row execute function referral_guard();

-- The referrer may now update their own referral (to thank or withdraw); the guard above decides what's allowed.
drop policy if exists "respond" on referrals;
create policy "respond" on referrals for update to authenticated using (auth.uid() in (recipient, sender));
revoke update on referrals from authenticated;
grant update (status, response_note, responded_at, decline_reason, thanks_note) on referrals to authenticated;

-- Psychologist: accept / decline (with reason) / complete, with an optional note.
create or replace function respond_referral(ref_id uuid, new_status text, reason text default null, note text default null)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if new_status not in ('accepted','declined','completed') then raise exception 'Unknown answer'; end if;
  update referrals set status = new_status,
         decline_reason = case when new_status = 'declined' then coalesce(nullif(reason, ''), 'other') else decline_reason end,
         response_note = case when nullif(btrim(coalesce(note, '')), '') is null then response_note else left(btrim(note), 300) end
   where id = ref_id and recipient = auth.uid();
  if not found then raise exception 'Referral not found'; end if;
end $$;

-- Referrer: one short thank-you after the referral is accepted.
create or replace function thank_referral(ref_id uuid, note text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update referrals set thanks_note = left(btrim(coalesce(note, '')), 300) where id = ref_id and sender = auth.uid();
  if not found then raise exception 'Referral not found'; end if;
end $$;

-- Referrer: take back a referral that hasn't been answered yet.
create or replace function withdraw_referral(ref_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update referrals set status = 'withdrawn' where id = ref_id and sender = auth.uid();
  if not found then raise exception 'Referral not found'; end if;
end $$;

revoke all on function respond_referral(uuid, text, text, text) from public, anon;
revoke all on function thank_referral(uuid, text) from public, anon;
revoke all on function withdraw_referral(uuid) from public, anon;
grant execute on function respond_referral(uuid, text, text, text) to authenticated;
grant execute on function thank_referral(uuid, text) to authenticated;
grant execute on function withdraw_referral(uuid) to authenticated;

-- Clearer alerts for every step.
create or replace function notify_referral() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text; why text;
begin
  if tg_op = 'INSERT' then
    select full_name into nm from profiles where id = new.sender;
    insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', 'New referral from ' || nm, '/referrals');
    return new;
  end if;

  if new.status <> old.status then
    if new.status = 'withdrawn' then
      select full_name into nm from profiles where id = new.sender;
      insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', nm || ' withdrew a referral they sent you', '/referrals');
    else
      select full_name into nm from profiles where id = new.recipient;
      why := case new.decline_reason
        when 'not_taking_clients' then 'not taking new clients right now'
        when 'outside_expertise'  then 'outside their area of practice'
        when 'location_or_mode'   then 'location or session mode doesn''t fit'
        when 'language'           then 'language doesn''t fit'
        else null end;
      insert into notifications (user_id, kind, body, link) values (new.sender, 'referral',
        case new.status
          when 'accepted'  then nm || ' accepted your referral. You can thank them on the referral.'
          when 'declined'  then nm || ' declined your referral' || coalesce(' (' || why || ')', '')
          when 'completed' then nm || ' marked your referral completed'
          else nm || ' ' || new.status || ' your referral' end,
        '/referrals?tab=sent');
    end if;
  end if;

  if new.thanks_note is not null and old.thanks_note is null then
    select full_name into nm from profiles where id = new.sender;
    insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', nm || ' sent you a thank-you for accepting their referral', '/referrals');
  end if;
  return new;
end $$;
drop trigger if exists referrals_notify on referrals;
create trigger referrals_notify after insert or update on referrals for each row execute function notify_referral();

-- Word filter (030), block words only: referral texts are private between two people, so nothing is copied to admins.
do $$ begin
  if to_regproc('public.moderation_check') is not null then
    drop trigger if exists zz_word_filter on referrals;
    create trigger zz_word_filter before insert or update on referrals for each row
      execute function moderation_check('referral', 'sender', 'block_only', 'concern', 'notes', 'response_note', 'thanks_note');
  end if;
end $$;

-- ===== 035 supervision circles =====
-- Fix pack 035: peer supervision circles. Safe to run more than once. Also appended to schema.sql.
-- Run after 019 (scheduled rooms). 030 (word filter) is optional: if it's installed, circle names are checked too.
--
-- A circle is a small private group (up to 8 people) that meets in a voice room on a repeating slot,
-- for example every other Thursday at 8 PM, to talk through difficult cases.
--   * Invite only. Circles never appear in the feed, search or the public room list.
--   * The lead invites their connections. An invite has to be accepted, and joining means agreeing
--     to share no client names or identifying details.
--   * Every circle has its own group chat (a normal group in Messages) for notes between meetings.
--   * The next meeting is always planned as a private scheduled room (fix 019), so members get the
--     15-minute reminder and "live now" alert. Any member can start the room, not only the lead.
--   * When a meeting has started, been skipped, or is more than an hour overdue, the next one is planned.
--   * If the lead leaves, the member who joined first takes over. When the last member leaves, the circle ends.
-- Notification kind: 'circle' (invites, joins, schedule changes).

-- ---------- Tables ----------
create table if not exists circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 80),
  about text check (about is null or char_length(about) <= 600),
  style text not null default 'peer' check (style in ('peer', 'guided')),   -- guided = a senior psychologist leads
  lead uuid references profiles on delete set null,
  created_by uuid references profiles on delete set null,
  every_days int not null default 14 check (every_days in (7, 14, 28)),
  first_at timestamptz not null,                     -- the first meeting; later ones repeat from it
  tz text not null default 'Asia/Kolkata',           -- the lead's time zone, so 8 PM stays 8 PM
  duration_min int not null default 60 check (duration_min between 30 and 120),
  conversation_id uuid references conversations on delete set null,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists circle_members (
  circle_id uuid not null references circles on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  agreed_at timestamptz not null default now(),      -- agreed to share no client identifiers
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists circle_members_user_idx on circle_members (user_id);

create table if not exists circle_invites (
  circle_id uuid not null references circles on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  invited_by uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists circle_invites_user_idx on circle_invites (user_id);

alter table scheduled_rooms add column if not exists circle_id uuid references circles on delete cascade;
create index if not exists scheduled_rooms_circle_idx on scheduled_rooms (circle_id, starts_at);
alter table rooms add column if not exists circle_id uuid references circles on delete set null;

-- ---------- Helpers ----------
create or replace function is_circle_member(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_members where circle_id = cid and user_id = auth.uid());
$$;
create or replace function is_circle_lead(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circles where id = cid and lead = auth.uid() and archived_at is null);
$$;
create or replace function circle_invited(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_invites where circle_id = cid and user_id = auth.uid());
$$;
-- Members plus open invites. A circle holds 8 people at most.
create or replace function circle_seats_taken(cid uuid) returns int
language sql stable security definer set search_path = public as $$
  select ((select count(*) from circle_members where circle_id = cid) + (select count(*) from circle_invites where circle_id = cid))::int;
$$;
create or replace function circle_has_member(cid uuid, uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from circle_members where circle_id = cid and user_id = uid);
$$;
grant execute on function is_circle_member(uuid), is_circle_lead(uuid), circle_invited(uuid), circle_seats_taken(uuid), circle_has_member(uuid, uuid) to authenticated;

-- ---------- Who can see what ----------
alter table circles enable row level security;
alter table circle_members enable row level security;
alter table circle_invites enable row level security;

drop policy if exists "read" on circles;
create policy "read" on circles for select to authenticated using (is_circle_member(id) or circle_invited(id));
revoke insert, update, delete on circles from authenticated;
grant select on circles to authenticated;

drop policy if exists "read" on circle_members;
create policy "read" on circle_members for select to authenticated using (is_circle_member(circle_id) or circle_invited(circle_id));
revoke insert, update, delete on circle_members from authenticated;
grant select on circle_members to authenticated;

drop policy if exists "read" on circle_invites;
create policy "read" on circle_invites for select to authenticated using (user_id = auth.uid() or is_circle_member(circle_id));
drop policy if exists "lead invites" on circle_invites;
create policy "lead invites" on circle_invites for insert to authenticated with check (
  invited_by = auth.uid() and is_active() and is_circle_lead(circle_id)
  and user_id <> auth.uid() and are_connected(auth.uid(), user_id) and not blocked_between(auth.uid(), user_id)
  and not circle_has_member(circle_id, user_id) and circle_seats_taken(circle_id) < 8);
drop policy if exists "decline or withdraw" on circle_invites;
create policy "decline or withdraw" on circle_invites for delete to authenticated using (user_id = auth.uid() or is_circle_lead(circle_id));
revoke update on circle_invites from authenticated;
grant select, insert, delete on circle_invites to authenticated;

-- Circle meetings are private scheduled rooms; members see them without a per-meeting invite.
create or replace function can_see_sroom(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from scheduled_rooms s
     where s.id = sid
       and (s.host = auth.uid()
            or (s.circle_id is not null and is_circle_member(s.circle_id))
            or (not blocked_between(s.host, auth.uid())
                and (not s.is_private or exists (select 1 from scheduled_room_invites i where i.sroom_id = s.id and i.user_id = auth.uid())))));
$$;

-- ---------- Alerts ----------
create or replace function notify_circle_invite() returns trigger
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  select * into c from circles where id = new.circle_id;
  insert into notifications (user_id, kind, body, link)
  values (new.user_id, 'circle', host_name(new.invited_by) || ' invited you to the supervision circle "' || c.name || '"', '/circles/' || c.id);
  return new;
end $$;
drop trigger if exists circle_invites_notify on circle_invites;
create trigger circle_invites_notify after insert on circle_invites for each row execute function notify_circle_invite();

-- ---------- Scheduling ----------
-- The first meeting time at or after `after`, repeating every N days in the circle's own time zone.
create or replace function circle_next_slot(c circles, after timestamptz) returns timestamptz
language plpgsql stable as $$
declare la timestamp; lb timestamp; k int; nx timestamptz;
begin
  if after <= c.first_at then return c.first_at; end if;
  la := c.first_at at time zone c.tz;
  lb := after at time zone c.tz;
  k := ceil(extract(epoch from (lb - la)) / (c.every_days * 86400.0))::int;
  nx := (la + make_interval(days => k * c.every_days)) at time zone c.tz;
  if nx < after then nx := (la + make_interval(days => (k + 1) * c.every_days)) at time zone c.tz; end if;
  return nx;
end $$;

-- Makes sure the circle's next meeting is planned, and returns it. Members (and the database timer) call it.
create or replace function circle_ensure_next(cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare c circles; sid uuid; last_at timestamptz; nx timestamptz;
begin
  if auth.uid() is not null and not is_circle_member(cid) then return null; end if;
  select * into c from circles where id = cid for update;
  if c.id is null or c.archived_at is not null then return null; end if;

  -- The lead's account is gone: the member who joined first takes over. Nobody left: the circle ends.
  if c.lead is null or not exists (select 1 from circle_members where circle_id = cid and user_id = c.lead) then
    select user_id into c.lead from circle_members where circle_id = cid order by joined_at limit 1;
    if c.lead is null then
      update circles set archived_at = now() where id = cid;
      return null;
    end if;
    update circles set lead = c.lead where id = cid;
  end if;

  select id into sid from scheduled_rooms
   where circle_id = cid and cancelled_at is null and room_id is null and starts_at > now() - interval '1 hour'
   order by starts_at limit 1;
  if sid is not null then return sid; end if;

  select max(starts_at) into last_at from scheduled_rooms where circle_id = cid;
  nx := circle_next_slot(c, greatest(now(), coalesce(last_at + interval '1 minute', now())));
  insert into scheduled_rooms (host, title, about, is_private, starts_at, duration_min, circle_id)
  values (c.lead, c.name, 'Supervision circle meeting. Please share no client names or identifying details.', true, nx, c.duration_min, cid)
  returning id into sid;
  -- Every member is "Going" by default, so they get the reminders. They can untick it for one meeting.
  insert into scheduled_room_rsvps (sroom_id, user_id, going)
  select sid, user_id, true from circle_members where circle_id = cid and user_id <> c.lead
  on conflict do nothing;
  return sid;
end $$;
grant execute on function circle_ensure_next(uuid) to authenticated;

-- The database timer runs this every 10 minutes.
create or replace function circle_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from circles where archived_at is null loop
    perform circle_ensure_next(r.id); n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function circle_tick() from public, anon, authenticated;

-- Hand over the lead (and the host of the planned meeting) to the member who joined first.
create or replace function circle_hand_over(cid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare nl uuid; c circles;
begin
  select * into c from circles where id = cid;
  select user_id into nl from circle_members where circle_id = cid order by joined_at limit 1;
  if nl is null then
    update circles set archived_at = now() where id = cid;
    update scheduled_rooms set cancelled_at = now() where circle_id = cid and room_id is null and cancelled_at is null;
    return null;
  end if;
  update circles set lead = nl where id = cid;
  perform set_config('psy.system', 'on', true);
  update scheduled_rooms set host = nl where circle_id = cid and room_id is null and cancelled_at is null;
  perform set_config('psy.system', 'off', true);
  delete from scheduled_room_rsvps r using scheduled_rooms s
   where r.sroom_id = s.id and s.circle_id = cid and s.room_id is null and r.user_id = nl;
  insert into notifications (user_id, kind, body, link)
  values (nl, 'circle', 'You now lead the supervision circle "' || c.name || '"', '/circles/' || cid);
  return nl;
end $$;
revoke execute on function circle_hand_over(uuid) from public, anon, authenticated;

-- ---------- Actions (all go through these, so the rules live in one place) ----------
create or replace function create_circle(p_name text, p_about text, p_style text, p_every_days int, p_first_at timestamptz,
                                         p_duration_min int, p_tz text, p_agree boolean) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); conv uuid; cid uuid;
begin
  if me is null or not is_active() then raise exception 'Your account can''t create circles right now'; end if;
  if not coalesce(p_agree, false) then raise exception 'Please agree to share no client names or identifying details'; end if;
  if (select count(*) from circles where lead = me and archived_at is null) >= 5 then
    raise exception 'You can lead up to 5 circles at a time';
  end if;
  if p_first_at is null or p_first_at < now() - interval '5 minutes' then raise exception 'Pick a first meeting time in the future'; end if;
  if p_first_at > now() + interval '120 days' then raise exception 'Pick a first meeting within the next 4 months'; end if;
  begin perform now() at time zone coalesce(p_tz, 'Asia/Kolkata');
  exception when others then p_tz := 'Asia/Kolkata'; end;

  insert into conversations (is_group, title, created_by) values (true, btrim(p_name), me) returning id into conv;
  insert into conversation_members (conversation_id, user_id, is_admin) values (conv, me, true);
  insert into circles (name, about, style, lead, created_by, every_days, first_at, tz, duration_min, conversation_id)
  values (btrim(p_name), nullif(btrim(coalesce(p_about, '')), ''), coalesce(p_style, 'peer'), me, me, p_every_days, p_first_at,
          coalesce(p_tz, 'Asia/Kolkata'), p_duration_min, conv)
  returning id into cid;
  insert into circle_members (circle_id, user_id) values (cid, me);
  perform circle_ensure_next(cid);
  return cid;
end $$;
grant execute on function create_circle(text, text, text, int, timestamptz, int, text, boolean) to authenticated;

-- The lead edits the circle. A new day, time, length or name re-plans the next meeting.
create or replace function update_circle(cid uuid, p_name text, p_about text, p_style text, p_every_days int, p_first_at timestamptz,
                                         p_duration_min int, p_tz text) returns void
language plpgsql security definer set search_path = public as $$
declare c circles; replan boolean;
begin
  if not is_circle_lead(cid) then raise exception 'Only the circle''s lead can change it'; end if;
  select * into c from circles where id = cid for update;
  if p_first_at is distinct from c.first_at and p_first_at < now() - interval '5 minutes' then
    raise exception 'Pick a next meeting time in the future';
  end if;
  begin perform now() at time zone coalesce(p_tz, c.tz);
  exception when others then p_tz := c.tz; end;
  replan := p_first_at is distinct from c.first_at or p_every_days is distinct from c.every_days
         or p_duration_min is distinct from c.duration_min or btrim(p_name) is distinct from c.name;
  update circles set name = btrim(p_name), about = nullif(btrim(coalesce(p_about, '')), ''), style = coalesce(p_style, c.style),
         every_days = p_every_days, first_at = p_first_at, duration_min = p_duration_min, tz = coalesce(p_tz, c.tz)
   where id = cid;
  if c.conversation_id is not null and btrim(p_name) is distinct from c.name then
    update conversations set title = btrim(p_name) where id = c.conversation_id;
  end if;
  if replan then
    delete from scheduled_rooms where circle_id = cid and room_id is null and cancelled_at is null and starts_at > now() - interval '1 hour';
    perform circle_ensure_next(cid);
    insert into notifications (user_id, kind, body, link)
    select m.user_id, 'circle', host_name(auth.uid()) || ' updated the meeting plan for "' || btrim(p_name) || '"', '/circles/' || cid
      from circle_members m where m.circle_id = cid and m.user_id <> auth.uid();
  end if;
end $$;
grant execute on function update_circle(uuid, text, text, text, int, timestamptz, int, text) to authenticated;

-- Accept an invite. Joining means agreeing to keep client details out of the circle.
create or replace function join_circle(cid uuid, p_agree boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c circles;
begin
  if me is null or not is_active() then raise exception 'Your account can''t join circles right now'; end if;
  if not coalesce(p_agree, false) then raise exception 'Please agree to share no client names or identifying details'; end if;
  select * into c from circles where id = cid for update;
  if c.id is null or not exists (select 1 from circle_invites where circle_id = cid and user_id = me) then
    if circle_has_member(cid, me) then return; end if;
    raise exception 'This invite is no longer open';
  end if;
  if c.archived_at is not null then raise exception 'This circle has ended'; end if;
  if (select count(*) from circle_members where circle_id = cid) >= 8 then raise exception 'This circle is full (8 members)'; end if;
  if exists (select 1 from circle_members m where m.circle_id = cid and blocked_between(m.user_id, me)) then
    raise exception 'You can''t join this circle because of a block between you and a member';
  end if;

  delete from circle_invites where circle_id = cid and user_id = me;
  insert into circle_members (circle_id, user_id) values (cid, me) on conflict do nothing;
  if c.conversation_id is not null then
    insert into conversation_members (conversation_id, user_id) values (c.conversation_id, me) on conflict do nothing;
  end if;
  insert into scheduled_room_rsvps (sroom_id, user_id, going)
  select s.id, me, true from scheduled_rooms s
   where s.circle_id = cid and s.room_id is null and s.cancelled_at is null and s.starts_at > now() - interval '1 hour' and s.host <> me
  on conflict do nothing;
  insert into notifications (user_id, kind, body, link)
  select m.user_id, 'circle', host_name(me) || ' joined your circle "' || c.name || '"', '/circles/' || cid
    from circle_members m where m.circle_id = cid and m.user_id <> me;
  perform circle_ensure_next(cid);
end $$;
grant execute on function join_circle(uuid, boolean) to authenticated;

-- Shared by leaving and being removed: out of the member list, the group chat and future meetings.
create or replace function circle_drop_member(cid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  select * into c from circles where id = cid;
  delete from circle_members where circle_id = cid and user_id = uid;
  if c.conversation_id is not null then
    delete from conversation_members where conversation_id = c.conversation_id and user_id = uid;
  end if;
  delete from scheduled_room_rsvps r using scheduled_rooms s
   where r.sroom_id = s.id and s.circle_id = cid and s.room_id is null and r.user_id = uid;
  if c.lead = uid then perform circle_hand_over(cid); end if;
end $$;
revoke execute on function circle_drop_member(uuid, uuid) from public, anon, authenticated;

create or replace function leave_circle(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_circle_member(cid) then raise exception 'You''re not in this circle'; end if;
  perform 1 from circles where id = cid for update;
  perform circle_drop_member(cid, auth.uid());
end $$;
grant execute on function leave_circle(uuid) to authenticated;

create or replace function remove_circle_member(cid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  if not is_circle_lead(cid) then raise exception 'Only the circle''s lead can remove members'; end if;
  if uid = auth.uid() then raise exception 'To step away from your own circle, use Leave circle'; end if;
  select * into c from circles where id = cid for update;
  if not circle_has_member(cid, uid) then return; end if;
  perform circle_drop_member(cid, uid);
  insert into notifications (user_id, kind, body, link)
  values (uid, 'circle', 'You are no longer in the supervision circle "' || c.name || '"', '/circles');
end $$;
grant execute on function remove_circle_member(uuid, uuid) to authenticated;

-- The lead closes the circle. The group chat stays so members keep their notes.
create or replace function end_circle(cid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c circles;
begin
  if not is_circle_lead(cid) then raise exception 'Only the circle''s lead can end it'; end if;
  select * into c from circles where id = cid for update;
  update circles set archived_at = now() where id = cid;
  update scheduled_rooms set cancelled_at = now() where circle_id = cid and room_id is null and cancelled_at is null;
  delete from circle_invites where circle_id = cid;
  insert into notifications (user_id, kind, body, link)
  select m.user_id, 'circle', host_name(auth.uid()) || ' closed the supervision circle "' || c.name || '"', '/circles/' || cid
    from circle_members m where m.circle_id = cid and m.user_id <> auth.uid();
end $$;
grant execute on function end_circle(uuid) to authenticated;

-- ---------- Starting a planned room (same as fix 019, plus: any circle member can start a circle meeting) ----------
create or replace function start_scheduled_room(sid uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare s scheduled_rooms; rid uuid; me uuid := auth.uid();
begin
  select * into s from scheduled_rooms where id = sid for update;
  if s.id is null or (s.host <> me and not (s.circle_id is not null and is_circle_member(s.circle_id))) then
    raise exception 'Only the host can start this room';
  end if;
  if not is_active() then raise exception 'Your account is on hold'; end if;
  if s.cancelled_at is not null then raise exception 'This room was cancelled'; end if;
  if s.room_id is not null then
    if exists (select 1 from rooms where id = s.room_id and live) then return s.room_id; end if;
    raise exception 'This room has already ended';
  end if;

  insert into rooms (host, title, is_private, live, circle_id) values (me, s.title, s.is_private, true, s.circle_id) returning id into rid;
  insert into room_participants (room_id, user_id, role) values (rid, me, 'host');
  if s.is_private then
    insert into room_invites (room_id, user_id)
    select rid, u from (select user_id u from scheduled_room_invites where sroom_id = sid
                        union select user_id from scheduled_room_rsvps where sroom_id = sid
                        union select s.host
                        union select user_id from circle_members where s.circle_id is not null and circle_id = s.circle_id) x
     where u <> me and not blocked_between(u, me)
    on conflict do nothing;
  end if;
  perform set_config('psy.system', 'on', true);
  update scheduled_rooms set room_id = rid where id = sid;
  perform set_config('psy.system', 'off', true);

  insert into notifications (user_id, kind, body, link)
  select r.user_id, 'room', '"' || s.title || '" is live now. Tap to join', '/rooms/' || rid
    from scheduled_room_rsvps r
   where r.sroom_id = sid and r.user_id <> me and not blocked_between(r.user_id, me)
     and not exists (select 1 from notifications n where n.user_id = r.user_id and n.link = '/rooms/' || rid);
  -- A circle's next meeting is planned as soon as this one starts.
  if s.circle_id is not null then perform circle_ensure_next(s.circle_id); end if;
  return rid;
end $$;
grant execute on function start_scheduled_room(uuid) to authenticated;

-- ---------- Word filter (only if fix 030 is installed) ----------
do $$ begin
  if exists (select 1 from pg_proc where proname = 'moderation_check') then
    drop trigger if exists zz_word_filter on circles;
    create trigger zz_word_filter before insert or update on circles for each row
      execute function moderation_check('circle', 'lead', 'block_only', 'name', 'about');
  end if;
end $$;

-- ---------- Download my data: add circles ----------
create or replace function export_my_data() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d jsonb; extra jsonb;
begin
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from profiles p where id = auth.uid()),
    'phone', (select to_jsonb(ph) from profile_phones ph where user_id = auth.uid()),
    'work_history', (select coalesce(jsonb_agg(w), '[]') from work_history w where user_id = auth.uid()),
    'connections', (select coalesce(jsonb_agg(c), '[]') from connections c where auth.uid() in (requester, addressee)),
    'posts', (select coalesce(jsonb_agg(x), '[]') from posts x where author = auth.uid()),
    'comments', (select coalesce(jsonb_agg(x), '[]') from comments x where author = auth.uid()),
    'messages_sent', (select coalesce(jsonb_agg(x), '[]') from messages x where sender = auth.uid()),
    'referrals', (select coalesce(jsonb_agg(x), '[]') from referrals x where auth.uid() in (sender, recipient)),
    'reports_made', (select coalesce(jsonb_agg(x), '[]') from reports x where reporter = auth.uid()),
    'topics_followed', (select coalesce(jsonb_agg(x), '[]') from topic_follows x where user_id = auth.uid()),
    'marked_helpful', (select coalesce(jsonb_agg(x), '[]') from post_helpful x where user_id = auth.uid()),
    'saved_posts', (select coalesce(jsonb_agg(x), '[]') from saved_posts x where user_id = auth.uid()),
    'job_posts', (select coalesce(jsonb_agg(x), '[]') from job_posts x where poster = auth.uid()),
    'job_reports_made', (select coalesce(jsonb_agg(x), '[]') from job_reports x where reporter = auth.uid()),
    'circles', (select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'about', c.about, 'lead', c.lead = auth.uid(),
                  'joined_at', m.joined_at, 'agreed_at', m.agreed_at, 'ended_at', c.archived_at)), '[]')
                  from circle_members m join circles c on c.id = m.circle_id where m.user_id = auth.uid()),
    'exported_at', now()
  ) into d;
  if to_regclass('public.mentor_offers') is not null then
    execute $q$ select jsonb_build_object(
      'mentor_offer', (select to_jsonb(o) from mentor_offers o where user_id = auth.uid()),
      'mentor_requests', (select coalesce(jsonb_agg(r), '[]') from mentor_requests r where auth.uid() in (mentee, mentor)),
      'research_posts', (select coalesce(jsonb_agg(r), '[]') from research_posts r where author = auth.uid())) $q$ into extra;
    d := d || extra;
  end if;
  return d;
end $$;

-- ---------- Live updates and the timer ----------
do $$ begin alter publication supabase_realtime add table circles; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table circle_members; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table circle_invites; exception when others then null; end $$;

do $$ begin
  perform cron.schedule('psyhuddle-circle-meetings', '*/10 * * * *', 'select public.circle_tick()');
exception when others then raise notice 'Circle schedule not set (the app still plans meetings when members open it): %', sqlerrm; end $$;

-- Fix pack 036: help emails for people who started signing up but didn't finish. Safe to run more than once.
-- Also appended to schema.sql. Run it after 027 (weekly digest), which set up the Gmail sender and app_url.
--
--   * Someone counts as "stuck" when they started an account but never reached "Enter PsyHuddle", at one of
--     three steps:  code     = asked for a sign-up code but never verified it
--                   password = verified the code but never chose their name and password
--                   profile  = has an account (email or LinkedIn) but never finished "Set up your profile"
--     People on the waiting list or on hold are never emailed: they already finished sign-up.
--   * About 3 hours after their last sign-up activity they get ONE friendly email with a step-by-step guide,
--     and at most ONE follow-up 3 days later. Never more than that automatically, and only for sign-ups
--     started in the last 14 days. Emails go out between 9 AM and 9 PM India time.
--   * Every email asks "Where did you get stuck?" (one tap), and replies go to the team's Gmail.
--   * Every email has "Stop these emails" and "Delete my details" links that work without signing in.
--   * Admin > Sign-ups lists everyone who is stuck, which step, what they told us, and has a
--     "Send help email" button (also for people who got stuck before this was switched on).
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- Needed from 027; created here too in case 027 was skipped.
create table if not exists app_private (name text primary key, value text not null);
alter table app_private enable row level security;
revoke all on app_private from anon, authenticated;
insert into app_private (name, value) values ('digest_key', encode(gen_random_bytes(24), 'hex')) on conflict do nothing;
insert into app_private (name, value) values ('app_url', 'https://psyhuddle.com') on conflict do nothing;

-- Private: one row per person we've emailed (or who answered). Only the database and admins (via functions) read it.
create table if not exists signup_nudges (
  user_id uuid primary key references profiles on delete cascade,
  token text not null unique default encode(gen_random_bytes(18), 'hex'),
  sent_count int not null default 0,          -- help emails sent so far (automatic + by an admin)
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  last_step text,                             -- step they were at when the last email went out
  sending_at timestamptz,                     -- an email is on its way (stops double sends)
  opted_out_at timestamptz,                   -- pressed "Stop these emails"
  reason text,                                -- what they picked under "Where did you get stuck?"
  note text,                                  -- anything they typed
  answered_at timestamptz
);
alter table signup_nudges enable row level security;
revoke all on signup_nudges from anon, authenticated;

-- Which sign-up step someone stopped at, or null when they finished (or there's nothing to help with).
create or replace function signup_stuck_step(uid uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p.consent_at is not null or p.status <> 'active' then null
    when u.email_confirmed_at is null and u.confirmed_at is null and coalesce(p.signup_method, 'email') = 'email' then 'code'
    when coalesce(p.signup_method, 'email') = 'email' and coalesce(u.encrypted_password, '') = '' then 'password'
    else 'profile'
  end
  from profiles p join auth.users u on u.id = p.id
  where p.id = uid;
$$;
revoke execute on function signup_stuck_step(uuid) from public, anon, authenticated;

-- One person's details for the email.
create or replace function signup_nudge_row(uid uuid)
returns table (user_id uuid, email text, name text, step text, token text, sent_count int, started_at timestamptz)
language sql stable security definer set search_path = public as $$
  select p.id, u.email::text, nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''),
         signup_stuck_step(p.id), n.token, n.sent_count, u.created_at
    from profiles p join auth.users u on u.id = p.id join signup_nudges n on n.user_id = p.id
   where p.id = uid;
$$;
revoke execute on function signup_nudge_row(uuid) from public, anon, authenticated;

-- Who is due an automatic email right now. Waits 3 hours after their last sign-up activity (sending a code,
-- verifying, setting a password all count), so nobody gets emailed while they are still filling things in.
create or replace function signup_nudges_due() returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id
    from profiles p join auth.users u on u.id = p.id
    left join signup_nudges n on n.user_id = p.id
   where p.consent_at is null and p.status = 'active'
     and u.email is not null and u.email like '%@%'
     and u.created_at > now() - interval '14 days'
     and greatest(u.created_at, coalesce(u.updated_at, u.created_at), coalesce(u.last_sign_in_at, u.created_at)) < now() - interval '3 hours'
     and (n.user_id is null or (n.opted_out_at is null and (n.sending_at is null or n.sending_at < now() - interval '15 minutes')))
     and (coalesce(n.sent_count, 0) = 0
          or (n.sent_count = 1 and n.last_sent_at < now() - interval '3 days'))
     and signup_stuck_step(p.id) is not null;
$$;
revoke execute on function signup_nudges_due() from public, anon, authenticated;

-- The app's server calls this (with the secret key) to collect the next batch of help emails.
create or replace function claim_signup_nudges(k text, lim int default 10)
returns table (user_id uuid, email text, name text, step text, token text, sent_count int, started_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare uid uuid;
begin
  if k is null or k <> coalesce((select value from app_private where name = 'digest_key'), '') then return; end if;
  for uid in select d from signup_nudges_due() d limit least(greatest(coalesce(lim, 10), 1), 25) loop
    insert into signup_nudges (user_id) values (uid) on conflict on constraint signup_nudges_pkey do nothing;
    update signup_nudges n set sending_at = now(), sent_count = n.sent_count + 1, last_sent_at = now(),
           first_sent_at = coalesce(n.first_sent_at, now()), last_step = signup_stuck_step(uid)
     where n.user_id = uid;
    return query select * from signup_nudge_row(uid);
  end loop;
end $$;
revoke execute on function claim_signup_nudges(text, int) from public;
grant execute on function claim_signup_nudges(text, int) to anon, authenticated;

-- After an email goes out (ok = true) or fails (ok = false: undo the count so it is tried again later).
-- Callable by the server with the secret key, or by an admin for the "Send help email" button.
create or replace function signup_nudge_done(k text, uid uuid, ok boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_admin() or (k is not null and k = coalesce((select value from app_private where name = 'digest_key'), ''))) then return; end if;
  if ok then
    update signup_nudges set sending_at = null where user_id = uid;
  else
    update signup_nudges set sending_at = null, sent_count = greatest(sent_count - 1, 0),
           first_sent_at = case when sent_count <= 1 then null else first_sent_at end,
           last_sent_at = case when sent_count <= 1 then null else last_sent_at end
     where user_id = uid;
  end if;
end $$;
revoke execute on function signup_nudge_done(text, uuid, boolean) from public;
grant execute on function signup_nudge_done(text, uuid, boolean) to anon, authenticated;

-- Admin > Sign-ups: everyone who started in the last 90 days and hasn't finished.
create or replace function admin_stuck_signups()
returns table (user_id uuid, email text, full_name text, signup_method text, step text, started_at timestamptz,
               last_activity timestamptz, sent_count int, last_sent_at timestamptz, opted_out boolean,
               reason text, note text, answered_at timestamptz, next_auto_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
    select p.id, u.email::text, nullif(trim(coalesce(p.salutation || ' ', '') || p.full_name), ''), coalesce(p.signup_method, 'email'),
           signup_stuck_step(p.id), u.created_at,
           greatest(u.created_at, coalesce(u.updated_at, u.created_at), coalesce(u.last_sign_in_at, u.created_at)),
           coalesce(n.sent_count, 0), n.last_sent_at, n.opted_out_at is not null, n.reason, n.note, n.answered_at,
           case
             when n.opted_out_at is not null or u.created_at < now() - interval '14 days' then null
             when coalesce(n.sent_count, 0) = 0 then greatest(u.created_at, coalesce(u.updated_at, u.created_at), coalesce(u.last_sign_in_at, u.created_at)) + interval '3 hours'
             when n.sent_count = 1 and n.last_sent_at + interval '3 days' < u.created_at + interval '14 days' then n.last_sent_at + interval '3 days'
           end
      from profiles p join auth.users u on u.id = p.id
      left join signup_nudges n on n.user_id = p.id
     where p.consent_at is null and p.status = 'active' and u.created_at > now() - interval '90 days'
       and signup_stuck_step(p.id) is not null
     order by coalesce(n.answered_at, u.created_at) desc;
end $$;
revoke execute on function admin_stuck_signups() from public, anon;
grant execute on function admin_stuck_signups() to authenticated;

-- Admin > Sign-ups > "Send help email": claims one email for this person (not more than once in 10 minutes,
-- never to someone who pressed "Stop these emails" or who has finished signing up).
create or replace function admin_claim_signup_nudge(uid uuid)
returns table (user_id uuid, email text, name text, step text, token text, sent_count int, started_at timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare n signup_nudges;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if signup_stuck_step(uid) is null then raise exception 'This person has already finished signing up.'; end if;
  insert into signup_nudges (user_id) values (uid) on conflict on constraint signup_nudges_pkey do nothing;
  select * into n from signup_nudges s where s.user_id = uid for update;
  if n.opted_out_at is not null then raise exception 'They asked not to get these emails.'; end if;
  if n.last_sent_at is not null and n.last_sent_at > now() - interval '10 minutes' then
    raise exception 'A help email went to them a few minutes ago.';
  end if;
  update signup_nudges s set sending_at = now(), sent_count = s.sent_count + 1, last_sent_at = now(),
         first_sent_at = coalesce(s.first_sent_at, now()), last_step = signup_stuck_step(uid)
   where s.user_id = uid;
  return query select * from signup_nudge_row(uid);
end $$;
revoke execute on function admin_claim_signup_nudge(uuid) from public, anon;
grant execute on function admin_claim_signup_nudge(uuid) to authenticated;

-- ---------- The help page linked from the email (works without signing in, by the private code) ----------

-- What the page needs: first name, step, a masked email, and what they already told us.
create or replace function signup_help_info(t text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if t is null or length(t) < 20 then return null; end if;
  select n.*, u.email::text as email, p.full_name, p.consent_at, signup_stuck_step(n.user_id) as step
    into r from signup_nudges n join profiles p on p.id = n.user_id join auth.users u on u.id = n.user_id
   where n.token = t;
  if not found then return null; end if;
  return jsonb_build_object(
    'name', nullif(split_part(trim(coalesce(r.full_name, '')), ' ', 1), ''),
    'step', r.step, 'done', r.consent_at is not null,
    'email', regexp_replace(r.email, '^(.)[^@]*(.@)', '\1•••\2'),
    'opted_out', r.opted_out_at is not null, 'reason', r.reason, 'note', r.note);
end $$;
revoke execute on function signup_help_info(text) from public;
grant execute on function signup_help_info(text) to anon, authenticated;

-- "Where did you get stuck?" One tap in the email saves the reason; the page can add a note.
-- Admins get one bell notification the first time someone answers.
create or replace function signup_help_answer(t text, why text, extra text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid; first boolean;
begin
  if t is null or length(t) < 20 then return false; end if;
  if why is not null and why not in ('no_code','code_failed','password','profile','not_sure','other') then why := 'other'; end if;
  select user_id, answered_at is null into uid, first from signup_nudges where token = t;
  if uid is null then return false; end if;
  update signup_nudges set reason = coalesce(why, reason), note = coalesce(nullif(left(trim(extra), 1000), ''), note), answered_at = now()
   where user_id = uid;
  if first then
    insert into notifications (user_id, kind, body, link)
    select a.id, 'admin', 'Someone who got stuck at sign-up told us why. See Admin > Sign-ups.', '/admin?tab=signups'
      from profiles a where a.is_admin;
  end if;
  return true;
end $$;
revoke execute on function signup_help_answer(text, text, text) from public;
grant execute on function signup_help_answer(text, text, text) to anon, authenticated;

-- "Stop these emails" (stop = true) or "Keep sending" (stop = false).
create or replace function signup_help_optout(t text, stop boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if t is null or length(t) < 20 then return false; end if;
  update signup_nudges set opted_out_at = case when coalesce(stop, true) then now() end where token = t;
  return found;
end $$;
revoke execute on function signup_help_optout(text, boolean) from public;
grant execute on function signup_help_optout(text, boolean) to anon, authenticated;

-- "Delete my details": removes the unfinished account and everything with it. Only for unfinished
-- sign-ups; members who finished delete their account from Settings instead.
create or replace function signup_help_delete(t text) returns boolean
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if t is null or length(t) < 20 then return false; end if;
  select n.user_id into uid from signup_nudges n join profiles p on p.id = n.user_id where n.token = t and p.consent_at is null;
  if uid is null then return false; end if;
  delete from auth.users where id = uid;
  return true;
end $$;
revoke execute on function signup_help_delete(text) from public;
grant execute on function signup_help_delete(text) to anon, authenticated;

-- ---------- The timer ----------
-- Every 15 minutes: if anyone is due and it's between 9 AM and 9 PM in India, ask the app to send a batch.
create or replace function signup_nudge_tick() returns int
language plpgsql security definer set search_path = public as $$
declare due int; hr int := extract(hour from now() at time zone 'Asia/Kolkata'); cfg_url text; cfg_key text;
begin
  if hr < 9 or hr >= 21 then return 0; end if;
  select count(*) into due from signup_nudges_due();
  if due > 0 and exists (select 1 from pg_extension where extname = 'pg_net') then
    select value into cfg_url from app_private where name = 'app_url';
    select value into cfg_key from app_private where name = 'digest_key';
    begin
      perform net.http_post(url := rtrim(cfg_url, '/') || '/api/signup-help',
                            body := jsonb_build_object('key', cfg_key),
                            headers := '{"Content-Type": "application/json"}'::jsonb,
                            timeout_milliseconds := 60000);
    exception when others then null;
    end;
  end if;
  return due;
end $$;
revoke execute on function signup_nudge_tick() from public, anon, authenticated;

do $$ begin create extension if not exists pg_net with schema extensions; exception when others then raise notice 'pg_net not enabled: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron with schema pg_catalog; exception when others then raise notice 'pg_cron not enabled: %', sqlerrm; end $$;
do $$ begin
  perform cron.schedule('psyhuddle-signup-help', '*/15 * * * *', 'select public.signup_nudge_tick()');
exception when others then raise notice 'Sign-up help schedule not set: %', sqlerrm; end $$;

-- To see who is stuck right now:            select * from signup_nudges_due();
-- To stop the automatic emails for everyone: select cron.unschedule('psyhuddle-signup-help');
-- Links in the emails use app_url. If the site has moved:
--   update app_private set value = 'https://psyhuddle.vercel.app' where name = 'app_url';

-- Fix pack 037: mood check-in redesign. Run after 033. Safe to run more than once. Also appended to schema.sql.
--
-- 1. wellbeing_checkins.reasons: up to 3 tags from a fixed list ("What is making you feel this way?").
--    Fixed words only, never free text.
-- 2. Members can edit today's check-in (the pencil on the summary card), only their own and only within
--    24 hours. user_id and created_at can't be changed.
-- PRIVACY is unchanged: own-only, no is_admin() clause, nothing feeds admin, usage, emails or alerts.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table wellbeing_checkins add column if not exists reasons text[] not null default '{}';

alter table wellbeing_checkins drop constraint if exists wellbeing_checkins_reasons_check;
alter table wellbeing_checkins add constraint wellbeing_checkins_reasons_check check (
  cardinality(reasons) <= 3 and reasons <@ array[
    'work','caseload','studies','family','friends','relationships','health','sleep',
    'thoughts','stress','self_care','life_change','loss','other'
  ]::text[]
);

drop policy if exists "own checkins update today" on wellbeing_checkins;
create policy "own checkins update today" on wellbeing_checkins for update to authenticated
  using (user_id = auth.uid() and created_at > now() - interval '1 day')
  with check (user_id = auth.uid());
grant update (feeling, reasons) on wellbeing_checkins to authenticated;

create or replace function guard_wellbeing_checkin_edit() returns trigger
language plpgsql as $$
begin
  new.user_id := old.user_id;
  new.created_at := old.created_at;
  return new;
end $$;
drop trigger if exists wellbeing_checkins_edit_guard on wellbeing_checkins;
create trigger wellbeing_checkins_edit_guard before update on wellbeing_checkins for each row execute function guard_wellbeing_checkin_edit();

-- Fix pack 038: group chat settings, pinned messages and message ticks. Safe to run more than once.
-- Also appended to schema.sql. Run after 030 (word filter) if you use it; works without it too.
--
-- 1. Groups get an optional description (up to 500 characters) and a "members can see who's in the group"
--    switch (on by default). Only a group admin can rename the group, change the description or flip the
--    switch. With the switch off, members see only themselves and the admins; the messages still show
--    each sender's name. Circle chats are renamed from the circle page, as before.
-- 2. A group admin can remove a member. The removed person gets a notification and loses the chat.
--    If the last admin leaves, the longest-standing member becomes admin so a group is never left without one.
-- 3. Pinned messages: anyone in the chat can pin up to 3 messages. Pinning a 4th unpins the oldest pin.
-- 4. Message ticks: each member's "delivered up to" time is saved when their app is open (checked every
--    30 seconds and whenever a message arrives). Read time was already saved when they open the chat; it
--    now uses the server clock. chat_receipts() tells the sender the oldest delivered/read time among the
--    other members, so in a group a message is "read" only once everyone has read it.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- ---------- 1. Description and member list switch ----------
alter table conversations add column if not exists description text;
alter table conversations add column if not exists members_visible boolean not null default true;
alter table conversations drop constraint if exists conversations_description_check;
alter table conversations add constraint conversations_description_check check (description is null or char_length(description) <= 500);

alter table conversation_members add column if not exists joined_at timestamptz not null default now();

-- Delivered time. Existing rows start at their read time so old chats don't all jump to two ticks.
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'conversation_members' and column_name = 'last_delivered_at') then
    alter table conversation_members add column last_delivered_at timestamptz not null default now();
    update conversation_members set last_delivered_at = last_read_at;
  end if;
end $$;

create or replace function is_chat_admin(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members where conversation_id = conv and user_id = auth.uid() and is_admin);
$$;
grant execute on function is_chat_admin(uuid) to authenticated;

create or replace function chat_members_visible(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select not is_group or members_visible from conversations where id = conv), true);
$$;
grant execute on function chat_members_visible(uuid) to authenticated;

-- Member list: everyone in the chat sees it, unless an admin has hidden it. Then members see themselves
-- and the admins; admins still see everyone.
drop policy if exists "read" on conversation_members;
create policy "read" on conversation_members for select to authenticated using (
  is_member(conversation_id)
  and (user_id = auth.uid() or is_admin or chat_members_visible(conversation_id) or is_chat_admin(conversation_id))
);

-- Group info changes go through update_group() only.
revoke update on conversations from authenticated;
drop policy if exists "rename" on conversations;

create or replace function update_group(conv uuid, p_title text, p_description text, p_members_visible boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  select * into c from conversations where id = conv;
  if c.id is null or not c.is_group then raise exception 'Group not found'; end if;
  if not is_chat_admin(conv) then raise exception 'Only a group admin can change the group info'; end if;
  if to_regclass('public.circles') is not null
     and exists (select 1 from circles where conversation_id = conv)
     and btrim(coalesce(p_title, '')) is distinct from c.title then
    raise exception 'Rename this circle from the circle page';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 80 then
    raise exception 'Group name needs 1 to 80 characters';
  end if;
  update conversations
     set title = btrim(p_title),
         description = nullif(btrim(coalesce(p_description, '')), ''),
         members_visible = coalesce(p_members_visible, true)
   where id = conv;
end $$;
grant execute on function update_group(uuid, text, text, boolean) to authenticated;

-- Word filter (030) also checks the description.
do $$ begin
  if exists (select 1 from pg_proc where proname = 'moderation_check') then
    drop trigger if exists zz_word_filter on conversations;
    create trigger zz_word_filter before insert or update on conversations for each row
      execute function moderation_check('group', 'created_by', 'block_only', 'title', 'description');
  end if;
end $$;

-- ---------- 2. Remove a member; never leave a group without an admin ----------
create or replace function remove_group_member(conv uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c conversations;
begin
  select * into c from conversations where id = conv;
  if c.id is null or not c.is_group then raise exception 'Group not found'; end if;
  if not is_chat_admin(conv) then raise exception 'Only a group admin can remove people'; end if;
  if uid = auth.uid() then raise exception 'Use Leave group to leave'; end if;
  if to_regclass('public.circles') is not null and exists (select 1 from circles where conversation_id = conv) then
    raise exception 'Manage circle members from the circle page';
  end if;
  delete from conversation_members where conversation_id = conv and user_id = uid;
  if not found then raise exception 'That person is not in this group'; end if;
  insert into notifications (user_id, kind, body, link)
    values (uid, 'message', 'You were removed from the group "' || coalesce(c.title, 'Group') || '"', '/messages');
end $$;
grant execute on function remove_group_member(uuid, uuid) to authenticated;

create or replace function keep_a_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.is_admin
     and exists (select 1 from conversations where id = old.conversation_id and is_group)
     and not exists (select 1 from conversation_members where conversation_id = old.conversation_id and is_admin) then
    update conversation_members set is_admin = true
     where (conversation_id, user_id) = (
       select conversation_id, user_id from conversation_members
        where conversation_id = old.conversation_id order by joined_at, user_id limit 1);
  end if;
  return null;
end $$;
drop trigger if exists conversation_members_keep_admin on conversation_members;
create trigger conversation_members_keep_admin after delete on conversation_members
  for each row execute function keep_a_group_admin();

-- ---------- 3. Pinned messages ----------
create table if not exists pinned_messages (
  message_id uuid primary key references messages on delete cascade,
  conversation_id uuid not null references conversations on delete cascade,
  pinned_by uuid references profiles on delete set null,
  pinned_at timestamptz not null default now()
);
create index if not exists pinned_messages_conv_idx on pinned_messages (conversation_id, pinned_at);
alter table pinned_messages enable row level security;
drop policy if exists "read" on pinned_messages;
create policy "read" on pinned_messages for select to authenticated using (is_member(conversation_id));
revoke insert, update, delete on pinned_messages from authenticated;
grant select on pinned_messages to authenticated;

create or replace function pin_message(msg uuid, pin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  select conversation_id into conv from messages where id = msg;
  if conv is null or not is_member(conv) then raise exception 'Message not found'; end if;
  if not can_send(conv) then raise exception 'You can only pin in chats you can write in'; end if;
  if pin then
    insert into pinned_messages (message_id, conversation_id, pinned_by) values (msg, conv, auth.uid())
      on conflict (message_id) do update set pinned_at = now(), pinned_by = auth.uid();
    delete from pinned_messages where message_id in (
      select message_id from pinned_messages where conversation_id = conv order by pinned_at desc offset 3);
  else
    delete from pinned_messages where message_id = msg;
  end if;
end $$;
grant execute on function pin_message(uuid, boolean) to authenticated;

-- ---------- 4. Delivered and read ticks ----------
-- Called by the app when it is open: everything up to now has reached this device.
create or replace function mark_chats_delivered() returns void
language sql security definer set search_path = public as $$
  update conversation_members set last_delivered_at = now()
   where user_id = auth.uid() and last_delivered_at < now();
$$;
grant execute on function mark_chats_delivered() to authenticated;

-- Called when you open a chat or a message arrives while it is open.
create or replace function mark_chat_read(conv uuid) returns void
language sql security definer set search_path = public as $$
  update conversation_members set last_read_at = now(), last_delivered_at = greatest(last_delivered_at, now())
   where conversation_id = conv and user_id = auth.uid();
$$;
grant execute on function mark_chat_read(uuid) to authenticated;

-- For the sender's ticks: the oldest delivered and read times among everyone else in the chat.
-- Works even when the member list is hidden (only times, no names).
create or replace function chat_receipts(conv uuid)
returns table (delivered_upto timestamptz, read_upto timestamptz, others int)
language sql stable security definer set search_path = public as $$
  select min(greatest(last_delivered_at, last_read_at)), min(last_read_at), count(*)::int
    from conversation_members
   where conversation_id = conv and user_id <> auth.uid() and is_member(conv);
$$;
grant execute on function chat_receipts(uuid) to authenticated;

-- The same for every chat you're in, for the ticks on the Messages list.
create or replace function my_chat_receipts()
returns table (conversation_id uuid, delivered_upto timestamptz, read_upto timestamptz, others int)
language sql stable security definer set search_path = public as $$
  select o.conversation_id, min(greatest(o.last_delivered_at, o.last_read_at)), min(o.last_read_at), count(*)::int
    from conversation_members mine
    join conversation_members o on o.conversation_id = mine.conversation_id and o.user_id <> mine.user_id
   where mine.user_id = auth.uid()
   group by o.conversation_id;
$$;
grant execute on function my_chat_receipts() to authenticated;

-- Fix pack 039: richer Messages screen. Run after 038. Safe to run more than once. Also appended to schema.sql.
--
-- 1. Pin chats to the top of your Messages list (only you see your pins). Up to 3 pinned chats;
--    pinning a 4th unpins the oldest.
-- 2. my_unread_counts(): how many unread messages each of your chats has, for the count badges.
-- Typing indicators need nothing here: they travel over the realtime channel and are never stored.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table conversation_members add column if not exists pinned_at timestamptz;

create or replace function pin_chat(conv uuid, pin boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(conv) then raise exception 'Chat not found'; end if;
  update conversation_members set pinned_at = case when pin then now() else null end
   where conversation_id = conv and user_id = auth.uid();
  if pin then
    update conversation_members set pinned_at = null
     where user_id = auth.uid() and conversation_id in (
       select conversation_id from conversation_members
        where user_id = auth.uid() and pinned_at is not null
        order by pinned_at desc offset 3);
  end if;
end $$;
grant execute on function pin_chat(uuid, boolean) to authenticated;

create or replace function my_unread_counts()
returns table (conversation_id uuid, unread int)
language sql stable security definer set search_path = public as $$
  select cm.conversation_id, count(m.id)::int
    from conversation_members cm
    join messages m on m.conversation_id = cm.conversation_id and m.sender <> auth.uid() and m.created_at > cm.last_read_at
   where cm.user_id = auth.uid()
   group by cm.conversation_id;
$$;
grant execute on function my_unread_counts() to authenticated;


-- Fix pack 043: PsyHuddle leaves the pilot (December 2026). Safe to run more than once. Run after 023.
--   * Removes the member cap, so every new sign-up goes straight in. Admins can still set a cap again
--     in Admin > Waiting list if sign-ups ever outgrow the free plans.
--   * Nobody is let in by this file. Open Admin > Waiting list, tap "Select all", then "Let in": each
--     person gets the in-app "You're in" notification AND a welcome email (sent by the app, through Gmail).
--   * welcome_emails remembers who got the welcome email, so nobody gets it twice.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

-- 1. No cap.
update pilot_settings set cap = null, updated_at = now() where id;

-- 2. Who has had the welcome email (one row per person, removed with their account).
create table if not exists welcome_emails (
  user_id uuid primary key references profiles(id) on delete cascade,
  sent_at timestamptz not null default now()
);
alter table welcome_emails enable row level security;
revoke all on welcome_emails from anon, authenticated;

-- 3. Admin: claim the welcome email for people just let in. Returns only people who are now in and
--    haven't had it yet, and marks them so a second tap can't send it twice.
create or replace function admin_claim_welcome_emails(ids uuid[])
returns table (user_id uuid, email text, name text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  return query
  with claimed as (
    insert into welcome_emails (user_id)
    select p.id from profiles p
     where p.id = any(ids[1:200]) and p.status::text = 'active' and p.consent_at is not null
    on conflict (user_id) do nothing
    returning welcome_emails.user_id
  )
  select c.user_id, u.email::text,
         trim(coalesce(p.salutation || ' ', '') || coalesce(nullif(p.full_name, ''), p.username))
    from claimed c join profiles p on p.id = c.user_id join auth.users u on u.id = c.user_id
   where u.email is not null;
end $$;

-- 4. Admin: if the email could not be sent, forget the claim so it can be tried again.
create or replace function admin_release_welcome_email(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  delete from welcome_emails where user_id = uid;
end $$;

revoke all on function admin_claim_welcome_emails(uuid[]) from public, anon;
revoke all on function admin_release_welcome_email(uuid) from public, anon;
grant execute on function admin_claim_welcome_emails(uuid[]) to authenticated;
grant execute on function admin_release_welcome_email(uuid) to authenticated;

-- 5. The launch welcome post (from fix 026) said "a small pilot of 50 members". Update its wording.
update posts set body = replace(body,
  'We''re starting as a small pilot of 50 members so we can listen closely and fix things fast.',
  'We''re small and growing, so we listen closely and fix things fast.')
 where body like '%small pilot of 50 members%';

-- Check: cap should be empty (null), and waiting shows how many people to let in.
select (select cap from pilot_settings where id) as cap,
       (select count(*) from profiles where status::text = 'waitlisted') as waiting;
