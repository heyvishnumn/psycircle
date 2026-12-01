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
