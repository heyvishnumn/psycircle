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
