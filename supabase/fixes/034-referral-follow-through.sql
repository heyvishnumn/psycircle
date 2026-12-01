-- Fix pack 034: referral follow-through. Safe to run more than once. Also appended to schema.sql.
--   * The psychologist who receives a referral accepts or declines it. A decline carries a short reason picked
--     from a list (not taking new clients, outside my area, and so on) and an optional note. An accept can carry
--     an optional note to the referrer too.
--   * The referrer is notified with the outcome, including the decline reason.
--   * Once a referral is accepted (or completed), the referrer can send one short thank-you note back. The
--     psychologist is notified and sees it on the referral.
--   * The referrer can withdraw a referral that hasn't been answered yet. The psychologist is told.
--   * Every change goes through rules in the database: only the psychologist can accept / decline / complete,
--     only the referrer can thank or withdraw, statuses only move forward (sent -> accepted -> completed,
--     sent -> declined, sent -> withdrawn), and notes are kept short (300 characters).
--   * No new client details: notes are about the referral, never about who the client is. The app says so.
--   * If the word filter (030) is installed, referral texts are checked against its "block" words too. If you run
--     030 later, run this file again afterwards to switch that on.
-- Run the whole file at once in Supabase: SQL Editor -> New query -> paste -> Run.

alter table referrals add column if not exists decline_reason text;
alter table referrals add column if not exists thanks_note text;
alter table referrals add column if not exists thanked_at timestamptz;
alter table referrals add column if not exists withdrawn_at timestamptz;

alter table referrals drop constraint if exists referrals_status_check;
alter table referrals add constraint referrals_status_check check (status in ('sent','accepted','declined','completed','withdrawn'));
alter table referrals drop constraint if exists referrals_decline_reason_check;
alter table referrals add constraint referrals_decline_reason_check check (decline_reason is null or decline_reason in
  ('not_taking_clients','outside_expertise','location_or_mode','language','other'));
alter table referrals drop constraint if exists referrals_note_length_check;
alter table referrals add constraint referrals_note_length_check
  check (coalesce(length(response_note), 0) <= 300 and coalesce(length(thanks_note), 0) <= 300);

-- Guards every update, whether it comes from the functions below or straight from the app.
create or replace function referral_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return new; end if;   -- SQL editor / admin maintenance

  if new.status is distinct from old.status then
    if new.status = 'withdrawn' then
      if me <> old.sender then raise exception 'Only the person who sent this referral can withdraw it'; end if;
      if old.status <> 'sent' then raise exception 'This referral has already been answered, so it can''t be withdrawn'; end if;
      new.withdrawn_at := now();
    else
      if me <> old.recipient then raise exception 'Only the psychologist who received this referral can answer it'; end if;
      if not ((old.status = 'sent' and new.status in ('accepted','declined')) or (old.status = 'accepted' and new.status = 'completed')) then
        raise exception 'This referral is already %', old.status;
      end if;
      new.responded_at := now();
      if new.status = 'declined' then new.decline_reason := coalesce(new.decline_reason, 'other');
      else new.decline_reason := old.decline_reason; end if;
    end if;
  elsif new.decline_reason is distinct from old.decline_reason then
    raise exception 'The decline reason can only be set when declining';
  end if;

  if new.response_note is distinct from old.response_note and me <> old.recipient then
    raise exception 'Only the psychologist can write the reply note';
  end if;

  if new.thanks_note is distinct from old.thanks_note then
    if me <> old.sender then raise exception 'Only the person who sent this referral can thank for it'; end if;
    if old.thanks_note is not null then raise exception 'You''ve already sent a thank-you for this referral'; end if;
    if new.status not in ('accepted','completed') then raise exception 'You can say thanks once the referral is accepted'; end if;
    if btrim(coalesce(new.thanks_note, '')) = '' then raise exception 'Write a short thank-you first'; end if;
    new.thanks_note := btrim(new.thanks_note);
    new.thanked_at := now();
  end if;

  new.response_note := nullif(btrim(coalesce(new.response_note, '')), '');
  return new;
end $$;
drop trigger if exists referrals_guard on referrals;
create trigger referrals_guard before update on referrals for each row execute function referral_guard();

-- The referrer may now update their own referral (to thank or withdraw); the guard above decides what's allowed.
drop policy if exists "respond" on referrals;
create policy "respond" on referrals for update to authenticated using (auth.uid() in (recipient, sender));
revoke update on referrals from authenticated;
grant update (status, response_note, responded_at, decline_reason, thanks_note) on referrals to authenticated;

-- Psychologist: accept / decline (with reason) / complete, with an optional note.
create or replace function respond_referral(ref_id uuid, new_status text, reason text default null, note text default null)
returns void language plpgsql security invoker set search_path = public as $$
begin
  if new_status not in ('accepted','declined','completed') then raise exception 'Unknown answer'; end if;
  update referrals set status = new_status,
         decline_reason = case when new_status = 'declined' then coalesce(nullif(reason, ''), 'other') else decline_reason end,
         response_note = case when nullif(btrim(coalesce(note, '')), '') is null then response_note else left(btrim(note), 300) end
   where id = ref_id and recipient = auth.uid();
  if not found then raise exception 'Referral not found'; end if;
end $$;

-- Referrer: one short thank-you after the referral is accepted.
create or replace function thank_referral(ref_id uuid, note text)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update referrals set thanks_note = left(btrim(coalesce(note, '')), 300) where id = ref_id and sender = auth.uid();
  if not found then raise exception 'Referral not found'; end if;
end $$;

-- Referrer: take back a referral that hasn't been answered yet.
create or replace function withdraw_referral(ref_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
begin
  update referrals set status = 'withdrawn' where id = ref_id and sender = auth.uid();
  if not found then raise exception 'Referral not found'; end if;
end $$;

revoke all on function respond_referral(uuid, text, text, text) from public, anon;
revoke all on function thank_referral(uuid, text) from public, anon;
revoke all on function withdraw_referral(uuid) from public, anon;
grant execute on function respond_referral(uuid, text, text, text) to authenticated;
grant execute on function thank_referral(uuid, text) to authenticated;
grant execute on function withdraw_referral(uuid) to authenticated;

-- Clearer alerts for every step.
create or replace function notify_referral() returns trigger
language plpgsql security definer set search_path = public as $$
declare nm text; why text;
begin
  if tg_op = 'INSERT' then
    select full_name into nm from profiles where id = new.sender;
    insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', 'New referral from ' || nm, '/referrals');
    return new;
  end if;

  if new.status <> old.status then
    if new.status = 'withdrawn' then
      select full_name into nm from profiles where id = new.sender;
      insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', nm || ' withdrew a referral they sent you', '/referrals');
    else
      select full_name into nm from profiles where id = new.recipient;
      why := case new.decline_reason
        when 'not_taking_clients' then 'not taking new clients right now'
        when 'outside_expertise'  then 'outside their area of practice'
        when 'location_or_mode'   then 'location or session mode doesn''t fit'
        when 'language'           then 'language doesn''t fit'
        else null end;
      insert into notifications (user_id, kind, body, link) values (new.sender, 'referral',
        case new.status
          when 'accepted'  then nm || ' accepted your referral. You can thank them on the referral.'
          when 'declined'  then nm || ' declined your referral' || coalesce(' (' || why || ')', '')
          when 'completed' then nm || ' marked your referral completed'
          else nm || ' ' || new.status || ' your referral' end,
        '/referrals?tab=sent');
    end if;
  end if;

  if new.thanks_note is not null and old.thanks_note is null then
    select full_name into nm from profiles where id = new.sender;
    insert into notifications (user_id, kind, body, link) values (new.recipient, 'referral', nm || ' sent you a thank-you for accepting their referral', '/referrals');
  end if;
  return new;
end $$;
drop trigger if exists referrals_notify on referrals;
create trigger referrals_notify after insert or update on referrals for each row execute function notify_referral();

-- Word filter (030), block words only: referral texts are private between two people, so nothing is copied to admins.
do $$ begin
  if to_regproc('public.moderation_check') is not null then
    drop trigger if exists zz_word_filter on referrals;
    create trigger zz_word_filter before insert or update on referrals for each row
      execute function moderation_check('referral', 'sender', 'block_only', 'concern', 'notes', 'response_note', 'thanks_note');
  end if;
end $$;
