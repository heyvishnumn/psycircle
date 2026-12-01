-- Fix pack 030: community guidelines + abusive language filter. Safe to run more than once. Also appended to schema.sql.
--   * profiles.guidelines_accepted_at: set when a member agrees to the Community guidelines (at sign-up, or once
--     for people who joined before the guidelines existed).
--   * A word list (moderation_terms) that admins can edit in Admin > Word filter. Each word either
--       - blocks: the post / comment / message is not saved and the member is asked to rephrase, or
--       - flags:  it is saved, but goes to Admin > Flagged for a person to keep or remove.
--     Matching is on whole words (so "Scunthorpe" or "assessment" never match), ignores case, l33t spelling
--     ("sh1t", "f@ck") and stretched letters ("fuuuuck"). A trailing * means "and any word starting with this".
--   * Clinical words are deliberately NOT on the list: suicide, self-harm, abuse, rape, sexual, kill, drugs,
--     porn, trauma and so on stay free to use, because psychologists discuss them every day.
--   * Covered: posts, comments, room chat, jobs, events, research board, library, scheduled rooms (block + flag);
--     private and group messages, group names, room titles, mentor requests and profiles (block only, so private
--     conversations are never copied to admins).
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists guidelines_accepted_at timestamptz;

create table if not exists moderation_terms (
  term text primary key check (length(term) between 2 and 60 and term = lower(term)),
  action text not null default 'block' check (action in ('block','flag')),
  note text,
  added_by uuid references profiles on delete set null,
  created_at timestamptz not null default now()
);
alter table moderation_terms enable row level security;
drop policy if exists "admin read" on moderation_terms;
create policy "admin read" on moderation_terms for select to authenticated using (is_admin());
drop policy if exists "admin add" on moderation_terms;
create policy "admin add" on moderation_terms for insert to authenticated with check (is_admin());
drop policy if exists "admin change" on moderation_terms;
create policy "admin change" on moderation_terms for update to authenticated using (is_admin());
drop policy if exists "admin remove" on moderation_terms;
create policy "admin remove" on moderation_terms for delete to authenticated using (is_admin());

create table if not exists moderation_flags (
  id uuid primary key default gen_random_uuid(),
  source text not null,                 -- post, comment, room_chat, job, event, research, resource, scheduled_room
  item_id uuid not null,
  author uuid references profiles on delete cascade,
  excerpt text not null default '',
  matched text[] not null default '{}',
  status text not null default 'open' check (status in ('open','kept','removed')),
  reviewed_by uuid references profiles on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists moderation_flags_open_idx on moderation_flags (status, created_at desc);
alter table moderation_flags enable row level security;
drop policy if exists "admin read" on moderation_flags;
create policy "admin read" on moderation_flags for select to authenticated using (is_admin());

-- Lower-case, undo l33t spelling (a ! counts as an i only between letters, so "Wow!" stays "wow"), squash stretched letters, and turn everything that isn't a letter into one space.
-- Keeps Latin letters and Devanagari (Hindi) so both scripts can be matched.
create or replace function moderation_normalise(t text) returns text
language sql immutable as $$
  select ' ' || btrim(regexp_replace(
           regexp_replace(translate(regexp_replace(lower(coalesce(t, '')), '([a-z])!(?=[a-z])', '\1i', 'g'),
                                       '@4$5103', 'aassioe'), '(.)\1{2,}', '\1', 'g'),
           '[^a-zऀ-ॿ]+', ' ', 'g')) || ' ';
$$;

-- Which listed words appear in a piece of text.
create or replace function moderation_match(t text) returns table (term text, action text)
language sql stable security definer set search_path = public as $$
  with x as (select moderation_normalise(t) as n)
  select m.term, m.action from moderation_terms m, x
  where case when right(m.term, 1) = '*'
             then position(' ' || btrim(moderation_normalise(rtrim(m.term, '*'))) in x.n) > 0
             else position(' ' || btrim(moderation_normalise(m.term)) || ' ' in x.n) > 0 end;
$$;
revoke all on function moderation_match(text) from public, anon;
grant execute on function moderation_match(text) to authenticated;

-- Trigger arguments: source name, author column, 'flag' or 'block_only', then the text columns to check.
create or replace function moderation_check() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  src text := tg_argv[0];
  who uuid := (to_jsonb(new) ->> tg_argv[1])::uuid;
  can_flag boolean := tg_argv[2] = 'flag';
  txt text := '';
  old_txt text := '';
  i int;
  blocked text[];
  flagged text[];
begin
  for i in 3 .. tg_nargs - 1 loop
    txt := txt || ' ' || coalesce(to_jsonb(new) ->> tg_argv[i], '');
    if tg_op = 'UPDATE' then old_txt := old_txt || ' ' || coalesce(to_jsonb(old) ->> tg_argv[i], ''); end if;
  end loop;
  if tg_op = 'UPDATE' and txt = old_txt then return new; end if;   -- the words didn't change (e.g. a status update)

  select array_agg(m.term) filter (where m.action = 'block'), array_agg(m.term) filter (where m.action = 'flag')
    into blocked, flagged from moderation_match(txt) m;

  if blocked is not null then
    raise exception 'PH_GUIDELINES: %', array_to_string(blocked, ', ')
      using errcode = 'P0001', hint = 'This goes against the PsyHuddle Community guidelines. Please rephrase it.';
  end if;

  if flagged is not null and can_flag
     and not exists (select 1 from moderation_flags f where f.item_id = new.id and f.status = 'open') then
    insert into moderation_flags (source, item_id, author, excerpt, matched)
      values (src, new.id, who, left(btrim(regexp_replace(txt, '\s+', ' ', 'g')), 400), flagged);
    insert into notifications (user_id, kind, body, link)
      select p.id, 'admin', 'The word filter flagged a ' || replace(src, '_', ' ') || ' for review', '/admin?tab=flagged'
      from profiles p where p.is_admin and p.id is distinct from who;
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select * from (values
    -- table,             source,           author,    mode,         columns
    ('posts',            'post',           'author',  'flag',       array['body']),
    ('comments',         'comment',        'author',  'flag',       array['body']),
    ('room_messages',    'room_chat',      'sender',  'flag',       array['body']),
    ('job_posts',        'job',            'poster',  'flag',       array['title','organisation','description','qualifications','experience','pay']),
    ('events',           'event',          'host',    'flag',       array['title','description','organiser']),
    ('research_posts',   'research',       'author',  'flag',       array['title','body']),
    ('resources',        'resource',       'author',  'flag',       array['title','description']),
    ('scheduled_rooms',  'scheduled_room', 'host',    'flag',       array['title','about']),
    ('messages',         'message',        'sender',  'block_only', array['body']),
    ('conversations',    'group',          'created_by', 'block_only', array['title']),
    ('rooms',            'room',           'host',    'block_only', array['title']),
    ('mentor_requests',  'mentor_request', 'mentee',  'block_only', array['message']),
    ('profiles',         'profile',        'id',      'block_only', array['full_name','username','headline','bio','organisation'])
  ) as t(tbl, src, author_col, mode, cols)
  loop
    if to_regclass('public.' || r.tbl) is null then continue; end if;   -- feature not installed yet
    execute format('drop trigger if exists zz_word_filter on %I', r.tbl);
    -- Profiles are checked when edited (onboarding, Edit profile), not when the sign-up itself creates the row.
    execute format('create trigger zz_word_filter before %s on %I for each row execute function moderation_check(%L, %L, %L, %s)',
      case when r.tbl = 'profiles' then 'update' else 'insert or update' end, r.tbl, r.src, r.author_col, r.mode, (select string_agg(quote_literal(c), ', ') from unnest(r.cols) c));
  end loop;
end $$;

-- Admin decision on a flagged item: 'keep' leaves it up, 'remove' deletes it and tells the author.
create or replace function moderation_review(fid uuid, decision text) returns void
language plpgsql security definer set search_path = public as $$
declare f moderation_flags; tbl text; what text;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  if decision not in ('keep','remove') then raise exception 'Unknown decision'; end if;
  select * into f from moderation_flags where id = fid;
  if not found then raise exception 'Flag not found'; end if;
  update moderation_flags set status = case decision when 'keep' then 'kept' else 'removed' end,
         reviewed_by = auth.uid(), reviewed_at = now() where id = fid;
  if decision = 'remove' then
    tbl := case f.source when 'post' then 'posts' when 'comment' then 'comments' when 'room_chat' then 'room_messages'
             when 'job' then 'job_posts' when 'event' then 'events' when 'research' then 'research_posts'
             when 'resource' then 'resources' when 'scheduled_room' then 'scheduled_rooms' end;
    what := case f.source when 'room_chat' then 'room chat message' when 'job' then 'job opening'
              when 'research' then 'research post' when 'resource' then 'library item' when 'scheduled_room' then 'scheduled room'
              else f.source end;
    if tbl is not null then execute format('delete from %I where id = $1', tbl) using f.item_id; end if;
    if f.author is not null then
      insert into notifications (user_id, kind, body, link)
        values (f.author, 'admin', 'An admin removed your ' || what || ' because it went against the Community guidelines.', '/guidelines');
    end if;
    -- Close any other open flags on the same item.
    update moderation_flags set status = 'removed', reviewed_by = auth.uid(), reviewed_at = now()
      where item_id = f.item_id and status = 'open';
  end if;
end $$;
revoke all on function moderation_review(uuid, text) from public, anon;
grant execute on function moderation_review(uuid, text) to authenticated;

-- Starter word list. Admins can add or remove words in Admin > Word filter.
insert into moderation_terms (term, action, note) values
  -- English: blocked
  ('fuck*','block','profanity'), ('motherfuck*','block','profanity'), ('fck','block','profanity'), ('fcking','block','profanity'),
  ('fuk','block','profanity'), ('fuking','block','profanity'), ('fukin','block','profanity'), ('f ck*','block','profanity'),
  ('mofo','block','profanity'), ('cunt*','block','profanity'), ('cocksuck*','block','profanity'),
  ('bitch*','block','abuse'), ('son of a bitch','block','abuse'), ('bastard*','block','abuse'),
  ('asshole*','block','abuse'), ('arsehole*','block','abuse'), ('dickhead*','block','abuse'), ('wanker*','block','abuse'),
  ('twat','block','abuse'), ('twats','block','abuse'), ('whore*','block','abuse'), ('slut*','block','abuse'),
  ('nigger*','block','racist slur'), ('nigga','block','racist slur'), ('niggas','block','racist slur'),
  ('faggot*','block','homophobic slur'), ('fags','block','homophobic slur'),
  ('tranny','block','transphobic slur'), ('trannies','block','transphobic slur'), ('shemale*','block','transphobic slur'),
  -- English: flagged for a person to look at (can be used innocently or quoted)
  ('shit','flag','profanity'), ('shitty','flag','profanity'), ('bullshit','flag','profanity'), ('piss off','flag','abuse'),
  ('dick','flag','abuse'), ('fag','flag','homophobic slur, also UK slang for cigarette'), ('pussy','flag','abuse'), ('retard','flag','ableist slur'), ('retards','flag','ableist slur'),
  ('retarded','flag','ableist slur (outdated clinical term)'), ('spastic','flag','ableist slur'), ('spaz','flag','ableist slur'),
  ('chink','flag','racist slur'), ('paki','flag','racist slur'), ('dyke','flag','homophobic slur'),
  ('kill yourself','flag','threat'), ('kys','flag','threat'), ('go die','flag','threat'),
  ('i will kill you','flag','threat'), ('i ll kill you','flag','threat'),
  -- Hindi / Hinglish (Latin letters): blocked
  ('madarchod*','block','Hindi abuse'), ('maderchod*','block','Hindi abuse'), ('madharchod*','block','Hindi abuse'),
  ('maadarchod*','block','Hindi abuse'), ('madarjaat','block','Hindi abuse'),
  ('behenchod*','block','Hindi abuse'), ('bhenchod*','block','Hindi abuse'), ('benchod*','block','Hindi abuse'),
  ('behnchod*','block','Hindi abuse'), ('bahenchod*','block','Hindi abuse'), ('bhencho','block','Hindi abuse'),
  ('bhosdike','block','Hindi abuse'), ('bhosdika','block','Hindi abuse'), ('bhosdi','block','Hindi abuse'),
  ('bhosdiwale','block','Hindi abuse'), ('bhosadi*','block','Hindi abuse'), ('bhosda','block','Hindi abuse'),
  ('bhosri*','block','Hindi abuse'), ('bsdk','block','Hindi abuse'),
  ('chutiya*','block','Hindi abuse'), ('chutia*','block','Hindi abuse'), ('chootiya*','block','Hindi abuse'),
  ('chutiye','block','Hindi abuse'), ('choot','block','Hindi abuse'),
  ('gandu','block','Hindi abuse'), ('gaandu','block','Hindi abuse'), ('gaand','block','Hindi abuse'),
  ('lavda','block','Hindi abuse'),
  ('lawda','block','Hindi abuse'), ('lodu','block','Hindi abuse'), ('lavde','block','Hindi abuse'),
  ('randiya','block','Hindi abuse'), ('randwa','block','Hindi abuse'), ('raand','block','Hindi abuse'),
  ('chodu','block','Hindi abuse'), ('chudai','block','Hindi abuse'), ('chudwa*','block','Hindi abuse'),
  ('jhaat','block','Hindi abuse'), ('jhaatu','block','Hindi abuse'), ('jhatu','block','Hindi abuse'), ('jhantu','block','Hindi abuse'),
  ('bhadwa','block','Hindi abuse'), ('bhadwe','block','Hindi abuse'), ('bhadve','block','Hindi abuse'), ('bhadva','block','Hindi abuse'),
  ('chinal','block','Hindi abuse'),
  -- Hindi / Hinglish: flagged (milder, or also an ordinary word)
  ('harami','flag','Hindi abuse'), ('haramkhor','flag','Hindi abuse'), ('haramzada','flag','Hindi abuse'), ('haramzadi','flag','Hindi abuse'),
  ('kamina','flag','Hindi abuse'), ('kameena','flag','Hindi abuse'), ('kamini','flag','Hindi abuse'),
  ('kutiya','flag','Hindi abuse'), ('kuttiya','flag','Hindi abuse'), ('kutte','flag','Hindi abuse'),
  ('tatti','flag','Hindi abuse'), ('gand','flag','Hindi abuse'), ('chamar','flag','caste slur'), ('bhangi','flag','caste slur'),
  ('hijde','flag','transphobic slur'), ('katua','flag','communal slur'),
  -- also ordinary words or names (Lund University, Randi, Niki Lauda, "chod do", "chut gaya"), so only flagged
  ('lund','flag','Hindi abuse'), ('randi','flag','Hindi abuse'), ('lauda','flag','Hindi abuse'), ('chod','flag','Hindi abuse'), ('chut','flag','Hindi abuse'),
  -- Hindi in Devanagari: blocked
  ('मादरचोद*','block','Hindi abuse'), ('बहनचोद*','block','Hindi abuse'),
  ('भेनचोद*','block','Hindi abuse'), ('चूतिया','block','Hindi abuse'), ('चुतिया','block','Hindi abuse'),
  ('चूतिये','block','Hindi abuse'), ('भोसड़ीके','block','Hindi abuse'), ('भोसडीके','block','Hindi abuse'), ('भोसड़ी','block','Hindi abuse'),
  ('गांडू','block','Hindi abuse'), ('गाण्डू','block','Hindi abuse'), ('लौड़ा','block','Hindi abuse'), ('लौडा','block','Hindi abuse'),
  ('लंड','block','Hindi abuse'), ('रंडी','block','Hindi abuse'), ('भड़वा','block','Hindi abuse'), ('भडवा','block','Hindi abuse'),
  -- Hindi in Devanagari: flagged
  ('हरामी','flag','Hindi abuse'), ('हरामजादा','flag','Hindi abuse'), ('हरामज़ादा','flag','Hindi abuse'), ('कमीना','flag','Hindi abuse'),
  ('कुतिया','flag','Hindi abuse'), ('कुत्तिया','flag','Hindi abuse')
on conflict (term) do nothing;
