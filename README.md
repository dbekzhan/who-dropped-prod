# Who Dropped Prod?

A short browser detective game set in a startup office, the night before Demo Day.

**Play it: https://who-dropped-prod.vercel.app**

Prod, the production database, is down, and the pager is going off. Somebody did it. Your job is to find out who.

![Office at night](assets/office-background-plate-900x1200.webp)

## Status

The case closed at 21:00 KST on 10 December 2026. The game is still playable as a cold case: scores are off, every answer can be revealed, and the full case file and room statistics are open.

Built live at Builder Day. The character art and the script were prepared before the event; the code, database and deploy were built during it.

## Repo contents

- `assets/` — character portraits and background art (900×1200 WebP)
- `src/` — the React app; it holds no game text, everything comes from the database
- `supabase/migrations/` — the private tables and the ten public functions that hold every rule and score
- `supabase/seed.sql` — **spoilers:** the full script, committed after the case closed

## Stack / run locally

Vite + React + TypeScript + Tailwind v4, backed by Supabase (anonymous auth, Postgres functions, Realtime broadcast). All game text comes from the database at runtime.

```sh
npm install
npm run dev     # http://localhost:5173
npm run build   # type-check + production build
```

Env (optional, public values are baked in as fallbacks): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`.
