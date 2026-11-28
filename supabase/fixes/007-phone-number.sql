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
