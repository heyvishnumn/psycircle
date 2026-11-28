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
