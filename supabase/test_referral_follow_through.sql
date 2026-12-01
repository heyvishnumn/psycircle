-- Behaviour tests for referral follow-through (fix 034). Run against a scratch database after schema.sql (needs 030 for the word filter check).
-- A refers, B is the psychologist, C is a stranger.
\set ON_ERROR_STOP 1
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','a@x.in','{"full_name":"Asha Sender"}'),
 ('00000000-0000-0000-0000-00000000000b','b@x.in','{"full_name":"Bina Psych"}'),
 ('00000000-0000-0000-0000-00000000000c','c@x.in','{"full_name":"Chitra Other"}');
update profiles set status='active', consent_at=now(), role='registered', accepts_referrals=true;
insert into moderation_terms (term, action) values ('badword','block');
create function pg_temp.as_user(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000' || u, false); $$;
set role authenticated;
do $$
declare r1 uuid; r2 uuid; r3 uuid; ok boolean; n int; s text;
begin
  perform pg_temp.as_user('a');
  insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Anxiety') returning id into r1;
  insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Low mood') returning id into r2;
  insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Stress') returning id into r3;
  -- sender cannot accept own referral
  begin perform respond_referral(r1, 'accepted'); ok := false; exception when others then ok := true; end; assert ok, 'sender accepted';
  begin update referrals set status='accepted' where id=r1; ok := (select status from referrals where id=r1) = 'sent'; exception when others then ok := true; end; assert ok, 'sender direct accept';
  -- sender cannot thank before accepted
  begin perform thank_referral(r1, 'Thanks!'); ok := false; exception when others then ok := true; end; assert ok, 'thanks before accept';
  -- word filter blocks
  begin insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'a badword here'); ok := false; exception when others then ok := sqlerrm like 'PH_GUIDELINES%'; end; assert ok, 'word filter';
  -- withdraw r3
  perform withdraw_referral(r3);
  assert (select status from referrals where id=r3) = 'withdrawn';

  perform pg_temp.as_user('c');
  begin perform respond_referral(r1, 'accepted'); ok := false; exception when others then ok := true; end; assert ok, 'stranger accepted';

  perform pg_temp.as_user('b');
  assert (select count(*) from notifications where user_id = auth.uid() and body like '%withdrew%') = 1, 'withdraw alert';
  begin perform respond_referral(r3, 'accepted'); ok := false; exception when others then ok := true; end; assert ok, 'accepted withdrawn';
  begin perform respond_referral(r1, 'completed'); ok := false; exception when others then ok := true; end; assert ok, 'skip to completed';
  perform respond_referral(r1, 'accepted', null, '  Thank you for thinking of me!  ');
  perform respond_referral(r2, 'declined', 'not_taking_clients', '');
  assert (select response_note from referrals where id=r1) = 'Thank you for thinking of me!', 'trimmed note';
  assert (select decline_reason from referrals where id=r2) = 'not_taking_clients';
  assert (select decline_reason from referrals where id=r1) is null;
  begin perform respond_referral(r2, 'accepted'); ok := false; exception when others then ok := true; end; assert ok, 're-answer declined';
  begin perform thank_referral(r1, 'self'); ok := false; exception when others then ok := true; end; assert ok, 'recipient thanks';
  begin perform respond_referral(r1, 'declined', 'nonsense'); ok := false; exception when others then ok := true; end; assert ok, 'bad reason';

  perform pg_temp.as_user('a');
  begin perform withdraw_referral(r1); ok := false; exception when others then ok := true; end; assert ok, 'withdraw answered';
  select string_agg(body, ' | ' order by created_at) into s from notifications where user_id = auth.uid();
  raise notice 'sender alerts: %', s;
  assert s like '%declined your referral (not taking new clients right now)%', 'decline alert';
  assert s like '%accepted your referral%';
  perform thank_referral(r1, ' Thanks so much for taking this on. ');
  assert (select thanks_note from referrals where id=r1) = 'Thanks so much for taking this on.';
  assert (select thanked_at from referrals where id=r1) is not null;
  begin perform thank_referral(r1, 'again'); ok := false; exception when others then ok := true; end; assert ok, 'thanks twice';
  begin perform thank_referral(r2, 'declined thanks'); ok := false; exception when others then ok := true; end; assert ok, 'thank declined';
  begin update referrals set response_note='hack' where id=r1; ok := false; exception when others then ok := true; end; assert ok, 'sender edits reply';

  perform pg_temp.as_user('b');
  assert (select count(*) from notifications where user_id = auth.uid() and body like '%thank-you%') = 1, 'thanks alert';
  perform respond_referral(r1, 'completed');
  assert (select response_note from referrals where id=r1) = 'Thank you for thinking of me!', 'note kept on complete';
  -- old app path still works (direct update by recipient)
  perform pg_temp.as_user('a');
  insert into referrals (sender, recipient, concern) values (auth.uid(), '00000000-0000-0000-0000-00000000000b', 'Old path') returning id into r3;
  perform pg_temp.as_user('b');
  update referrals set status='declined', response_note='Busy', responded_at=now() where id=r3;
  assert (select decline_reason from referrals where id=r3) = 'other', 'old path decline';
  raise notice 'ALL REFERRAL TESTS PASSED';
end $$;
