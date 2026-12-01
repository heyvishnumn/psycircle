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
