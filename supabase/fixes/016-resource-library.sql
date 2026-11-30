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
