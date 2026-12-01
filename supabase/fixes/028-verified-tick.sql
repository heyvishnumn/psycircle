-- Fix pack 028: verified tick. Safe to run more than once. Also appended to schema.sql.
--   * Adds profiles.verified_at / verified_by. A tick shows next to a member's name when verified_at is set.
--   * Only admins can give or remove the tick (Admin > Members > Verify). Members can't set it on themselves.
--   * If a verified member later changes their role, licence number or registration body, the tick is removed
--     automatically, because what the admin checked no longer matches the profile.
--   * The member gets a notification when they are verified.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table profiles add column if not exists verified_at timestamptz;
alter table profiles add column if not exists verified_by uuid references profiles on delete set null;

create or replace function guard_verified() returns trigger
language plpgsql as $$
begin
  if not is_admin() and auth.uid() is not null and coalesce(current_setting('psy.system', true), '') <> 'on' then
    -- members can't verify themselves
    new.verified_at := old.verified_at;
    new.verified_by := old.verified_by;
    -- changing what was checked clears the tick
    if new.role is distinct from old.role
       or new.licence_number is distinct from old.licence_number
       or new.licence_body is distinct from old.licence_body then
      new.verified_at := null;
      new.verified_by := null;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_verified on profiles;
create trigger profiles_verified before update on profiles for each row execute function guard_verified();

-- Admin action: give (on = true) or remove (on = false) the tick.
create or replace function set_verified(uid uuid, on_ boolean) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if not is_admin() then raise exception 'Admins only'; end if;
  update profiles
     set verified_at = case when on_ then now() else null end,
         verified_by = case when on_ then auth.uid() else null end
   where id = uid
  returning verified_at into t;
  if on_ then
    insert into notifications (user_id, kind, body, link)
    select uid, 'admin', 'Your profile is now verified by PsyHuddle. A tick shows next to your name.', '/u/' || username
      from profiles where id = uid;
  end if;
  return t;
end $$;
revoke all on function set_verified(uuid, boolean) from public, anon;
grant execute on function set_verified(uuid, boolean) to authenticated;
