# Who Dropped Prod?

A 5-minute murder mystery for developers. Prod, the production database, died the night before Demo Day. Question five suspects, lock in six facts about the night, and make one sealed accusation before the case closes. Then the killer is revealed on every screen at once.

**Play it: https://who-dropped-prod.vercel.app** (no sign-up, works on your phone)

![Who Dropped Prod? poster](docs/poster.png)

Built in 90 minutes at Supabase Builder Day Seoul, 10 December 2026, where it placed 19th of 68 entries with 7 votes ([see the leaderboard](https://supabase.com/builderday/city/seoul)). The case closed at 21:00 KST; the game is still playable as a cold case, with scores off, every answer revealable and the full case file open.

![19th place on the Builder Day Seoul leaderboard](docs/builderday-ranking.png)

## How it works

The browser never touches a table. A static React app on Vercel talks to one Supabase project, and only through ten Postgres functions. The tables sit in a private schema the API never exposes.

```mermaid
flowchart LR
  V["Vercel<br/>static files only"] -- "JS bundle" --> B["Player's browser<br/>public key only"]
  subgraph SB["Supabase"]
    Auth["Anonymous Auth"]
    F["10 Postgres functions<br/>every rule and score"]
    T[("9 private tables")]
    RT["Realtime Broadcast"]
  end
  B -- "sign in" --> Auth
  B -- "rpc" --> F
  F --> T
  F -- "on solve or accuse" --> RT
  RT -. "ping, re-fetch" .-> B
  B -. "direct read: refused" .-> T
```

- **Anonymous Auth:** everyone plays instantly, with no account.
- **Postgres functions as the whole backend:** ten `security definer` functions hold the question budget, guess cooldown, scoring, first-solver bonus and the close. None takes a stage number; the server derives it from the player's own rows.
- **Cheat-resistant by design:** the room was full of developers with dev tools open. Answers are sent only when earned, the culprit never leaves the database before the close, and the script stayed out of this public repo until the case closed.
- **Realtime Broadcast as a doorbell:** a solve or accusation pings a private channel, and browsers re-fetch the live leaderboard. If Realtime drops, the app falls back to polling.
- **One clock:** `closes_at` is a single database value. When it passes, every open page switches to the reveal, the board freezes, and the game carries on as a cold case.

The full technical write-up, with system, screen-flow, database and sequence diagrams, the function reference and the anti-cheat table, is in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Stack

| Layer | Tools |
|---|---|
| Frontend | Vite, React 19, TypeScript, Tailwind v4, `@supabase/supabase-js` |
| Backend | Supabase Postgres functions, anonymous Auth, Realtime Broadcast |
| Hosting | Vercel, deploys on every push |
| Built with | Claude Code and the Supabase MCP server |

## Repo contents

- `src/` — the React app. It holds no game text: everything comes from the database at runtime.
- `supabase/migrations/` — the private tables and the ten public functions.
- `supabase/seed.sql` — **spoilers:** the full script, committed after the case closed.
- `assets/` — character portraits and background art (900×1200 WebP), prepared before the event.
- `docs/` — architecture write-up and the event poster.

## Run locally

```sh
npm install
npm run dev     # http://localhost:5173
npm run build   # type-check + production build
```

Env (optional, the public values are built in as fallbacks): `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env.local`.

To run your own copy, create a Supabase project, apply `supabase/migrations/` in order, run `supabase/seed.sql`, turn on anonymous sign-ins, and set `closes_at` in `private.config` to when your case should close.
