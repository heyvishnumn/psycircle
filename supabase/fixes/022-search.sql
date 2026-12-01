-- Fix pack 022: the "Search people, topics" box. Safe to run more than once. Also appended to schema.sql.
--   * Finds members by name, username, headline, city, country, organisation (unless hidden), specialisations,
--     languages and the topics they mentor on.
--   * Never shows: yourself, accounts on hold or suspended, people who haven't finished sign-up,
--     or anyone you blocked or who blocked you. Phone numbers are never part of search.
--   * Posts, library links and events are searched by the app itself, under the rules those tables already have.
create or replace function search_people(q text, lim int default 20) returns setof profiles
language sql stable security definer set search_path = public as $$
  with t as (
    select s, '%' || replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat,
           replace(replace(replace(s, '\', '\\'), '%', '\%'), '_', '\_') || '%' as pre
      from (select nullif(btrim(regexp_replace(coalesce(q, ''), '\s+', ' ', 'g')), '') as s) x
  )
  select p.* from profiles p, t
   where t.s is not null and auth.uid() is not null
     and p.id <> auth.uid()
     and p.status = 'active' and p.consent_at is not null
     and not blocked_between(auth.uid(), p.id)
     and (p.full_name ilike t.pat or p.username ilike t.pat or p.headline ilike t.pat
          or p.city ilike t.pat or p.country ilike t.pat
          or (not p.hide_organisation and p.organisation ilike t.pat)
          or exists (select 1 from unnest(p.specialisations) x where x ilike t.pat)
          or exists (select 1 from unnest(p.languages) x where x ilike t.pat)
          or exists (select 1 from mentor_offers m, unnest(m.topics) x where m.user_id = p.id and m.open and x ilike t.pat))
   order by (p.full_name ilike t.pre or p.username ilike t.pre) desc,
            (p.full_name ilike t.pat or p.username ilike t.pat) desc,
            p.full_name
   limit least(greatest(coalesce(lim, 20), 1), 50);
$$;
revoke all on function search_people(text, int) from public, anon;
grant execute on function search_people(text, int) to authenticated;
