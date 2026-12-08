# PsyHuddle

A community platform for psychologists, psychology professionals, researchers and students (launched in India, open worldwide).

- **App:** Next.js 15 (installable as a phone app / PWA), Tailwind
- **Backend:** Supabase (Postgres with row-level security, auth, realtime, storage)
- **Voice rooms:** LiveKit
- **Setup:** see [SETUP.md](SETUP.md)

## Develop
```
cp .env.example .env.local   # fill in values
npm install
npm run dev
```
Database: `supabase/schema.sql` (idempotent, safe to re-run). Rule tests: `supabase/test_rules.sql` (run against a scratch database only).
