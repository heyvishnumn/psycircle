-- Behaviour tests for the referral directory (fix 029). Run against a scratch database after schema.sql.
-- A searches (lives in Kochi). B blocked by A, C blocked A, D on hold, E not accepting, G is a student, F/H/I are normal.
\set ON_ERROR_STOP 1
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha Rao"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Bina Blocked"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra Blocker"}'),
 ('00000000-0000-0000-0000-00000000000d','d@x.in','{"full_name":"Deepa Held"}'),
 ('00000000-0000-0000-0000-00000000000e','e@x.in','{"full_name":"Esha Busy"}'),
 ('00000000-0000-0000-0000-00000000000f','f@x.in','{"full_name":"Farah Khan"}'),
 ('00000000-0000-0000-0000-000000000001','g@x.in','{"full_name":"Gita Student"}'),
 ('00000000-0000-0000-0000-000000000002','h@x.in','{"full_name":"Hari Menon"}'),
 ('00000000-0000-0000-0000-000000000003','i@x.in','{"full_name":"Indu Nair"}');
update profiles set status='active', consent_at=now(), role='registered', accepts_referrals=true,
  country='India', city='Mumbai', languages='{English,Hindi}', specialisations='{Anxiety}', session_modes='{Online (video)}';
update profiles set city='Kochi' where id='00000000-0000-0000-0000-00000000000a';
update profiles set status='on_hold' where id='00000000-0000-0000-0000-00000000000d';
update profiles set accepts_referrals=false where id='00000000-0000-0000-0000-00000000000e';
update profiles set role='student' where id='00000000-0000-0000-0000-000000000001';
update profiles set city='Kochi', languages='{English,Malayalam}', specialisations='{Trauma / PTSD,EMDR}', session_modes='{In-person}' where id='00000000-0000-0000-0000-000000000002';
update profiles set country='United Arab Emirates', city='Dubai', languages='{Arabic,English}', session_modes='{Phone,Home visits}' where id='00000000-0000-0000-0000-000000000003';
insert into blocks values ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b'),
                          ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-00000000000a');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
set role authenticated;
do $$
declare names text;
begin
  -- No filters: F, H, I only; Kochi (same city as A) first.
  select string_agg(full_name, ',') into names from find_referral_psychologists();
  assert names = 'Hari Menon,Farah Khan,Indu Nair', 'no filters: ' || coalesce(names, '-');
  select string_agg(full_name, ',') into names from find_referral_psychologists(f_mode => 'in_person');
  assert names = 'Hari Menon,Indu Nair', 'in person: ' || coalesce(names, '-');
  select string_agg(full_name, ',') into names from find_referral_psychologists(f_mode => 'online');
  assert names = 'Farah Khan,Indu Nair', 'online: ' || coalesce(names, '-');
  select string_agg(full_name, ',') into names from find_referral_psychologists(f_language => 'malayalam');
  assert names = 'Hari Menon', 'language: ' || coalesce(names, '-');
  select string_agg(full_name, ',') into names from find_referral_psychologists(f_specialty => 'EMDR', f_city => 'koch');
  assert names = 'Hari Menon', 'specialty+city: ' || coalesce(names, '-');
  select string_agg(full_name, ',') into names from find_referral_psychologists(f_country => 'United Arab Emirates', f_language => 'Arabic');
  assert names = 'Indu Nair', 'country: ' || coalesce(names, '-');
  select string_agg(full_name, ',') into names from find_referral_psychologists(q => 'trauma');
  assert names = 'Hari Menon', 'keyword: ' || coalesce(names, '-');
  select count(*) into names from find_referral_psychologists(f_language => 'Tamil');
  assert names = '0', 'no match';
  raise notice 'referral directory tests passed';
end $$;
