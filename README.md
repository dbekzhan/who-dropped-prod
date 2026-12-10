# Who Dropped Prod?

A short browser detective game set in a startup office, the night before Demo Day.

**Play it: https://who-dropped-prod.vercel.app**

Prod, the production database, is down, and the pager is going off. Somebody did it. Your job is to find out who.

![Office at night](assets/office-background-plate-900x1200.webp)

## Status

Work in progress. The game is being built live at a hackathon. The character art was made before the event; everything else is built during it.

## Repo contents

- `assets/` — character portraits and background art (900×1200 WebP)

No spoilers live here. Play the game to solve the case.

## Stack / run locally

Vite + React + TypeScript + Tailwind v4, backed by Supabase (anonymous auth, Postgres functions, Realtime broadcast). All game text comes from the database at runtime.

```sh
npm install
npm run dev     # http://localhost:5173
npm run build   # type-check + production build
```

Env (optional, public values are baked in as fallbacks): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`.
