-- 042: The site moved to https://psyhuddle.com (December 2026).
-- Scheduled rooms, the weekly email digest, sign-up help emails and error alerts read this address
-- (app_private.app_url) to call the app from the database. Before this fix it still pointed at the old
-- vercel.app address, which only works while Vercel keeps redirecting it.
-- Safe to run more than once.

insert into app_private (name, value) values ('app_url', 'https://psyhuddle.com')
on conflict (name) do update set value = excluded.value;

-- Check: should show https://psyhuddle.com
select name, value from app_private where name = 'app_url';
