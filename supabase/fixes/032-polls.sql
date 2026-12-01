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
