# Putting PsyHuddle live (step by step)

All services below have free plans (see the limits in the README of this setup). Do them in this order. Claude can do most of the clicking with you if you share your screen in the Claude app.

## 1. Supabase (accounts, database, chat) — about 10 minutes
1. Go to https://supabase.com, sign up, click **New project**.
2. Name: `psycircle`. Region: **South Asia (Mumbai)**. Choose a strong database password and save it somewhere safe.
3. When it's ready, open **SQL Editor → New query**, paste the whole of `supabase/schema.sql`, and click **Run**.
4. **Authentication → Sign In / Providers → Email**: keep Email on, turn **Confirm email** on.
5. After SMTP is set up (step 2), edit BOTH **Authentication → Emails → Templates → Confirm signup** and **Magic Link** so the body shows the code, e.g.:
   `<h2>Your PsyHuddle code</h2><p>Enter this code to continue: <b>{{ .Token }}</b></p><p>It expires in 1 hour.</p>`
6. **Project Settings → API**: copy the **Project URL** and the **anon public key**. These go into Vercel (step 3).

## 2. Resend (sends the email codes) — about 10 minutes
Supabase's built-in email only sends a few emails an hour, which isn't enough for testers.
1. Sign up at https://resend.com. Create an API key.
2. In Supabase: **Authentication → Emails → SMTP Settings → Enable custom SMTP**.
   Host `smtp.resend.com`, port `465`, user `resend`, password = your Resend API key, sender `PsyHuddle <onboarding@resend.dev>`.
   **Setup actually used:** Gmail. Host `smtp.gmail.com`, port `465`, username and sender = `psycircle.team@gmail.com`, password = a Google app password created in that account (myaccount.google.com/apppasswords, needs 2-Step Verification), with spaces removed.
   (Until you own a domain, Resend's test sender only delivers to your own email. Buying a domain later removes this limit. See the note at the end.)

## 3. Vercel (the website) — about 5 minutes
1. Sign up at https://vercel.com with your GitHub account.
2. **Add New → Project → Import** the `psycircle` repository.
3. Under **Environment Variables**, add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from step 1.6 (Supabase "Connect" button → .env.local).
4. Click **Deploy**. You'll get a link like `https://psyhuddle.vercel.app`.
5. Back in Supabase: **Authentication → URL Configuration**. Set **Site URL** to your Vercel link and add `https://YOUR-LINK/auth/callback` under Redirect URLs.

## 4. Make yourself admin
Sign up on the live site, then in Supabase **SQL Editor** run:
`update profiles set is_admin = true where username = 'YOUR_USERNAME';`
Refresh the site and an **Admin** tab appears.

## 5. LiveKit (voice rooms) — about 5 minutes
1. Sign up at https://cloud.livekit.io and create a project.
2. **Settings → Keys → Create key**. Copy the URL (starts with `wss://`), API key and secret.
3. In Vercel → Project → Settings → Environment Variables add `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, then **Redeploy**.

## 6. LinkedIn sign-in (optional, can come later)
1. Create a LinkedIn **Company Page** for PsyHuddle (LinkedIn requires one).
2. At https://www.linkedin.com/developers/apps click **Create app**, linking it to that page.
3. On the **Products** tab, add **Sign In with LinkedIn using OpenID Connect**.
4. On the **Auth** tab, add the redirect URL shown in Supabase under **Authentication → Providers → LinkedIn (OIDC)**.
5. Paste the LinkedIn Client ID and Secret into that Supabase LinkedIn provider and turn it on.
6. In Vercel add `NEXT_PUBLIC_LINKEDIN_ENABLED` = `true` and redeploy, so the LinkedIn button appears.

## Installing on a phone
- **Android (Chrome):** open the link, tap ⋮ → **Install app** / **Add to Home screen**.
- **iPhone (Safari):** open the link, tap Share → **Add to Home Screen**.
It then opens full screen with the PsyHuddle icon, like a normal app.

## Notes
- Licence numbers are self-reported. Admins can change a member's badge in the Admin tab.
- A domain (around ₹800/year) lets email codes reach every tester through Resend and gives a cleaner link.

## Weekly email digest (fix 027)
1. In Supabase, run `supabase/fixes/027-weekly-email-digest.sql` (SQL Editor -> New query -> paste -> Run).
2. In Vercel -> Project -> Settings -> Environment Variables add `SMTP_USER` (the Gmail address that sends sign-up codes) and `SMTP_PASS` (its Google app password, the same one used in Supabase SMTP settings). Redeploy.
3. Test: Settings -> Weekly email digest -> "Email me a sample now".
The digest goes out on Mondays from 9:30 AM India time, 20 emails every 10 minutes (Gmail allows about 500 a day).

## Contact address and sending from psyhuddle.com
- The public contact address is `info@psyhuddle.com` (a Zoho Mail mailbox). It lives in `src/lib/contact.ts` and is shown on Privacy, Terms, Guidelines, the landing page footer and in the weekly digest. Replies to the digest, sign-up help and welcome emails go there (override with `SIGNUP_HELP_REPLY_TO` in Vercel).
- Zoho Mail's Forever Free plan has no SMTP/IMAP/POP, and even paid Zoho Mail forbids bulk sending (50 to 500 external emails an hour, depending on reputation), so it is not used to send app email.
- psyhuddle.com has a DMARC record with `p=quarantine`. Do NOT set the sender to an @psyhuddle.com address while emails still go through Gmail: they would fail DMARC and land in spam. Only switch the sender once a sending service (for example Zoho ZeptoMail, Brevo or Resend) has its DKIM/SPF records added in GoDaddy.
- The app reads `SMTP_HOST`, `SMTP_PORT` (465 = SSL, 587 = STARTTLS), `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` (e.g. `PsyHuddle <info@psyhuddle.com>`) from Vercel, so changing provider needs no code change. Use the same host/port/user/password in Supabase -> Authentication -> Emails -> SMTP Settings for the sign-up codes.
