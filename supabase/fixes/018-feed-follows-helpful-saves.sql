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
