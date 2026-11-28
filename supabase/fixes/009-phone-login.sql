-- Fix pack 009: sign in with the phone number on your profile, using your normal password. Safe to run more than once. Also appended to schema.sql.
-- The sign-in page sends phone + password here. Only when the password is right does it hand back the
-- account's email, which the page then uses for a normal email + password sign-in. A wrong password
-- reveals nothing, and 5 wrong tries on one number lock that number out of phone sign-in for 15 minutes.
create table if not exists phone_login_attempts (
  phone_digits text not null,
  at timestamptz not null default now()
);
create index if not exists phone_login_attempts_idx on phone_login_attempts (phone_digits, at);
alter table phone_login_attempts enable row level security; -- no policies: only the function below touches it

create or replace function phone_login_email(p_phone text, p_password text) returns text
language plpgsql volatile security definer set search_path = public, extensions, auth as $$
declare
  d text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  found_email text;
begin
  if length(d) < 7 or length(d) > 15 or coalesce(p_password, '') = '' then return null; end if;
  delete from phone_login_attempts where at < now() - interval '1 day';
  if (select count(*) from phone_login_attempts where phone_digits = d and at > now() - interval '15 minutes') >= 5 then
    raise exception 'Too many tries with this number. Please wait 15 minutes or sign in with your email.';
  end if;
  -- Match the full number, or the same number typed without its country code (last 10 digits).
  select u.email into found_email
    from profile_phones ph join auth.users u on u.id = ph.user_id
   where ph.phone <> ''
     and (regexp_replace(ph.phone, '\D', '', 'g') = d
          or (length(d) >= 10 and right(regexp_replace(ph.phone, '\D', '', 'g'), 10) = right(d, 10)))
     and u.encrypted_password is not null and u.encrypted_password <> ''
     and u.encrypted_password = crypt(p_password, u.encrypted_password)
   limit 1;
  if found_email is null then
    insert into phone_login_attempts (phone_digits) values (d);
  end if;
  return found_email;
end $$;
revoke all on function phone_login_email(text, text) from public;
grant execute on function phone_login_email(text, text) to anon, authenticated;
