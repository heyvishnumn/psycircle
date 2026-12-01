-- 026: Launch content, so the first members don't land on an empty app.
--
-- Everything here is posted as YOUR admin account, in your name. Nothing pretends to be another member,
-- there are no made-up job openings, and the only event is your own welcome room.
--
-- What it adds:
--   * 9 feed posts across topics (a welcome, introductions, and one conversation starter per topic)
--   * 1 public voice room scheduled for launch week (it shows under Rooms > Coming up, and members can RSVP)
--   * The same welcome room on the Events calendar
--   * 5 resources in the Library, all real public links
--
-- Before you run it, check the two settings just below:
--   my_email   leave blank to use the oldest admin account, or type your login email to be sure.
--   room_time  when the welcome room starts. Default: Sunday 6 December 2026, 7:00 PM India time.
--
-- Safe to run twice: if the welcome post is already there, it stops and changes nothing.
-- You can edit or delete any of this later in the app, like any of your own posts.
-- You still need to press Start on the room at the time (you'll get a "time to start" alert).

do $$
declare
  my_email  text        := '';                              -- e.g. 'you@gmail.com'
  room_time timestamptz := '2026-12-06 19:00 Asia/Kolkata';  -- welcome room start time
  me        uuid;
  app       text;
  sroom     uuid;
begin
  if coalesce(trim(my_email), '') <> '' then
    select p.id into me from profiles p join auth.users u on u.id = p.id where lower(u.email) = lower(trim(my_email));
    if me is null then raise exception 'No account found with email %', my_email; end if;
  else
    select id into me from profiles where is_admin order by created_at limit 1;
    if me is null then raise exception 'No admin account found. Put your login email in my_email at the top.'; end if;
  end if;

  if exists (select 1 from posts where author = me and body like 'Welcome to PsyHuddle!%') then
    raise notice 'Launch content is already there. Nothing changed.';
    return;
  end if;

  app := coalesce((select value from app_private where name = 'app_url'), 'https://psycircle.vercel.app');

  -- ---------- Feed posts (oldest first, so the welcome post sits at the top) ----------
  insert into posts (author, topic, body, created_at) values
  (me, 'events',
'Running a webinar, workshop, talk or conference? Add it under Events so members can find it and mark Going.

Online or in person, free or paid, anywhere in the world. Our first one is the PsyHuddle welcome room this Sunday evening. See you there.',
   now() - interval '80 minutes'),

  (me, 'jobs',
'The Jobs board is open.

If your clinic, school, hospital, lab or organisation is hiring, post it there: full-time roles, part-time, internships, RA positions and fellowships. Say who it''s open to (registered psychologists, students, researchers) and how to apply.

Please only post openings you''re allowed to share, and mark them filled when they close.',
   now() - interval '70 minutes'),

  (me, 'ethics',
'An ethics question to get us talking:

A client sends you a friend request or follows you on social media. What do you do, and how do you explain your policy to clients?

Codes and norms differ across countries, so do mention where you practise.',
   now() - interval '60 minutes'),

  (me, 'research',
'Researchers, what are you working on right now?

Share a line or two about your current project, and say if you''re open to collaborators or need participants. For a formal call, the Research board is the place to post it.',
   now() - interval '50 minutes'),

  (me, 'clinical',
'Practitioners: what''s one small habit that has made your sessions better?

It could be how you take notes, a question you always ask at intake, or how you close a session. Small things count.

One ground rule for this space: keep every example general. No client names, stories or details that could identify anyone.',
   now() - interval '40 minutes'),

  (me, 'clinical',
'Useful for referrals in India: Tele MANAS, the government''s national tele mental health helpline, is free and open 24x7 in many Indian languages.

Call 14416 or 1-800-891-4416.

If you know similar free helplines in other countries, please add them in the comments so we build one list together.',
   now() - interval '30 minutes'),

  (me, 'students',
'Students and early-career folks: what''s one thing you wish someone had told you in your first year of studying psychology?

Seniors, your answers here could save someone months of guesswork. And if you''d like ongoing guidance, try Ask a senior under Mentors.',
   now() - interval '20 minutes'),

  (me, 'general',
'Let''s start with introductions. Comment below with:

1. Your name and where you''re based
2. What you do (practice, research, teaching, studying)
3. One area of psychology you could talk about for hours

Then connect with a few people whose answers caught your eye.',
   now() - interval '10 minutes'),

  (me, 'general',
'Welcome to PsyHuddle!

This is a space for the psychology community: practising psychologists, researchers and students, in one place. We''re starting as a small pilot of 50 members so we can listen closely and fix things fast.

A few things to try this week:
• Finish your profile so people know who you are
• Follow 3 topics that matter to you
• Connect with people you know, and a few you''d like to
• Join our welcome voice room this Sunday at 7 PM (India time)

Something broken or confusing? Use Report a problem in Settings. Every bit of feedback shapes what we build next.

Glad you''re here.',
   now());

  -- ---------- Launch-week voice room (public; your connections get a "scheduled a room" alert) ----------
  insert into scheduled_rooms (host, title, about, is_private, starts_at, duration_min)
  values (me, 'Welcome to PsyHuddle: meet the first members',
'An informal hello for our first members. Introduce yourself, hear what PsyHuddle is for, and tell us what you''d like it to do next. Drop in for 10 minutes or stay the hour.',
          false, room_time, 60)
  returning id into sroom;

  -- ---------- The same room on the Events calendar ----------
  insert into events (host, title, description, kind, starts_at, ends_at, time_zone, format, link, topics, is_free, organiser)
  values (me, 'PsyHuddle welcome room',
'Our first live voice room. Meet other members, hear how the pilot works and share what you''d like PsyHuddle to do next. It runs in Rooms inside the app, so there''s nothing to install. Tap the link to RSVP and get a reminder 15 minutes before.',
          'other', room_time, room_time + interval '60 minutes', 'Asia/Kolkata', 'online',
          rtrim(app, '/') || '/rooms/upcoming/' || sroom, '{general,events}', true, 'PsyHuddle');

  -- ---------- Library: real, public, free resources ----------
  insert into resources (author, title, url, description, kind, topics) values
  (me, 'mhGAP Intervention Guide 2.0 (WHO)',
   'https://www.who.int/publications/i/item/9789241549790',
   'WHO''s free clinical guide for assessing and managing common mental, neurological and substance use conditions in non-specialist settings.',
   'reading_list', '{clinical}'),
  (me, 'Rehabilitation Council of India (RCI)',
   'https://rehabcouncil.nic.in/',
   'The body that registers clinical psychologists and rehabilitation professionals in India. Norms, circulars and registration information.',
   'link', '{clinical,students}'),
  (me, 'APA Ethical Principles of Psychologists and Code of Conduct',
   'https://www.apa.org/ethics/code',
   'The American Psychological Association''s ethics code. A widely used reference point, whichever country you practise in.',
   'reading_list', '{ethics}'),
  (me, 'JASP: free statistics software',
   'https://jasp-stats.org/',
   'Free, open-source alternative to SPSS with both classical and Bayesian analyses. Friendly for students and researchers.',
   'tool', '{research,students}'),
  (me, 'National Mental Health Programme (India)',
   'https://dghs.mohfw.gov.in/national-mental-health-programme.php',
   'Overview of India''s National Mental Health Programme from the Directorate General of Health Services, including Tele MANAS.',
   'link', '{clinical,general}')
  on conflict do nothing;   -- skips any link that's already in the Library

  raise notice 'Done: 9 posts, 1 scheduled room, 1 event and up to 5 Library links added.';
end $$;
