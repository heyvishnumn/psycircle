-- Fix pack 029: the referral directory ("Find a psychologist" when sending a referral). Safe to run more than once.
-- Also appended to schema.sql.
--   * Lists registered psychologists who accept referrals, filtered by name/keyword, country, city, language,
--     specialisation and session mode (online = Online (video) or Phone, in_person = In-person or Home visits).
--   * Never shows: yourself, accounts on hold or suspended, people who haven't finished sign-up,
--     or anyone you blocked or who blocked you. Phone numbers live in a separate table and are never returned.
--   * Until this is run, the app falls back to a plain query with the same filters (but without the block check).
create or replace function find_referral_psychologists(
  q text default null, f_country text default null, f_city text default null,
  f_language text default null, f_specialty text default null, f_mode text default null, lim int default 30
) returns setof profiles
language sql stable security definer set search_path = public as $$
  with t as (
    select nullif(btrim(q), '') as s, nullif(btrim(f_country), '') as c, nullif(btrim(f_city), '') as ci,
           nullif(btrim(f_language), '') as l, nullif(btrim(f_specialty), '') as sp, nullif(btrim(f_mode), '') as m
  ), me as (select city from profiles where id = auth.uid())
  select p.* from profiles p, t
   where auth.uid() is not null
     and p.id <> auth.uid()
     and p.role = 'registered' and p.accepts_referrals
     and p.status = 'active' and p.consent_at is not null
     and not blocked_between(auth.uid(), p.id)
     and (t.s is null or p.full_name ilike '%' || t.s || '%' or p.headline ilike '%' || t.s || '%'
          or p.city ilike '%' || t.s || '%'
          or exists (select 1 from unnest(p.specialisations) x where x ilike '%' || t.s || '%'))
     and (t.c is null or p.country = t.c)
     and (t.ci is null or p.city ilike '%' || t.ci || '%')
     and (t.l is null or exists (select 1 from unnest(p.languages) x where lower(x) = lower(t.l)))
     and (t.sp is null or exists (select 1 from unnest(p.specialisations) x where lower(x) = lower(t.sp)))
     and (t.m is null
          or (t.m = 'online' and p.session_modes && array['Online (video)', 'Phone'])
          or (t.m = 'in_person' and p.session_modes && array['In-person', 'Home visits']))
   order by (p.city is not null and lower(p.city) = lower((select city from me))) desc,
            (cardinality(p.specialisations) > 0 and cardinality(p.languages) > 0) desc,
            p.full_name
   limit least(greatest(coalesce(lim, 30), 1), 50);
$$;
revoke all on function find_referral_psychologists(text, text, text, text, text, text, int) from public, anon;
grant execute on function find_referral_psychologists(text, text, text, text, text, text, int) to authenticated;
