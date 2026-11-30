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
