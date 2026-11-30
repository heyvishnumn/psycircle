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
