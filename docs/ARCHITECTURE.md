# Architecture

**The browser never touches a table.** Who Dropped Prod? is a static React app on Vercel and one Supabase project. Players reach the data only through ten Postgres functions; the nine tables sit in a private schema the API never exposes. There is no custom server, no Edge Function and no AI call at play time.

| | |
|---|---|
| Frontend | Vite, React 19, TypeScript, Tailwind v4, `@supabase/supabase-js`. About 590 lines in five files |
| Hosting | Vercel, static build, deploys on every push to `main` |
| Backend | Supabase Postgres: 10 `security definer` functions, 9 tables in a `private` schema |
| Identity | Supabase anonymous sign-in, so players start without an account |
| Live updates | Supabase Realtime Broadcast on one private channel, with polling as a fallback |
| Build time | 90 minutes, at Supabase Builder Day Seoul, 10 December 2026 |

## System

Every request from the browser lands on Auth, the function layer or the broadcast channel. Only the functions, running as their owner, can read the tables.

```mermaid
flowchart LR
  V["Vercel<br/>static files only"] -- "JS bundle + portraits" --> B["Player's browser<br/>supabase-js, public key only"]
  subgraph SB["Supabase project"]
    Auth["Auth<br/>anonymous sign-in"]
    subgraph PUB["public schema, exposed by the Data API"]
      F["10 functions<br/>security definer, empty search_path"]
    end
    subgraph PRIV["private schema, not exposed"]
      T[("9 tables<br/>RLS on, no policies")]
    end
    RT["Realtime<br/>private channel: case"]
  end
  B -- "sign in on load" --> Auth
  B -- "supabase.rpc(fn, args) + JWT" --> F
  F -- "reads and writes" --> T
  F -- "realtime.send on solve or accuse" --> RT
  RT -. "broadcast ping, browser re-fetches" .-> B
  B -. "direct select: permission denied" .-> T
  SQL["SQL editor<br/>real script, kept out of git until the close"] --> T
  classDef secret fill:#ffe9e6,stroke:#ff6a5c,color:#1a0f12
  classDef open fill:#e7f6ea,stroke:#3d9a57,color:#10162e
  class T secret
  class F open
```

## Frontend

A thin client. It renders whatever the last function reply said and never computes a score or a stage number itself.

```mermaid
flowchart LR
  L["Landing<br/>join_game"] --> I["Interrogation<br/>get_state, ask, guess, reveal_stage"]
  I --> A["Accuse modal<br/>accuse"]
  I --> LB["Leaderboard drawer<br/>leaderboard"]
  I -- "closes_at reached:<br/>every open page switches" --> C["Case closed<br/>case_file, leaderboard"]
  C --> CF["Case file<br/>case_archive, case_stats"]
  C -. "cold case: same game, scores off" .-> I
```

Rules the client follows:

- **State** comes only from the last function response.
- **Time:** the countdown and the switch to the reveal use the offset between `server_time` and the device clock, so changing the device clock does nothing.
- **Text:** every database string and nickname is rendered as plain text. There is no `dangerouslySetInnerHTML`.
- **No game text in the bundle:** questions, answers, options and the culprit all arrive from the database at runtime. The deployed JavaScript was checked for spoilers while the case was open.
- **Realtime as a hint only:** a broadcast triggers a re-fetch of `leaderboard` and `get_state`, at most once every 2 seconds. If the channel isn't subscribed, the client polls `leaderboard` every 5 seconds, so the game works with Realtime switched off.

## Backend: ten functions

These are the only public surface. Each checks the rules, computes points and returns only what that player has earned. None of them takes a stage number: the server works it out from the player's own rows.

| Function | Input | Refuses unless | Reads | Writes | Broadcast |
|---|---|---|---|---|---|
| `join_game` | nickname | signed in; 2–20 letters, digits, space, `-`, `_`; unique ignoring case | config | players | |
| `get_state` | | signed in | all game tables | | |
| `ask` | question id | in the current stage; under 3 asked; not accused | questions, asked, progress | asked | |
| `guess` | option key | untried; 3 s since last guess; not accused | stages, guesses, progress | guesses, progress, milestones, players | on solve |
| `reveal_stage` | | before the close, someone in the room cracked this stage | milestones, stages | progress | |
| `accuse` | suspect key | no accusation yet | suspects, config | players | yes |
| `leaderboard` | | signed in; counts only rows written before the close | players, progress, config | | |
| `case_file` | | after the close; empty before | config, suspects, players | | |
| `case_stats` | | after the close; empty before | players, progress, guesses, milestones | | |
| `case_archive` | | after the close; empty before | stages, questions, milestones | | |

All ten are locked down the same way:

- `security definer` with `search_path` set to empty and every table schema-qualified.
- Execute revoked from `public` and `anon` and granted to `authenticated`. Anonymous users get the `authenticated` role, so they can play but nobody can call a function without signing in.
- Each move locks the player's row (`select ... for update`), so parallel requests can't sneak a fourth question or a second accusation past the checks.
- Only the database clock decides whether the case is closed.

### Scoring

- **Correct guess:** 100 points, minus 25 for each wrong guess already made on that stage.
- **First solver:** `insert into milestones ... on conflict do nothing`. If the row was inserted, this player was first and gets 50 more. The primary key on `stage` settles races.
- **At the close**, computed on read with no scheduled job: a correct accuser gets 300 plus 75 for each stage they never solved, which rewards an early correct accusation without beating a clean full run.

## Database

Everything lives in `private`. A player's current stage is never stored: it's one more than their number of `progress` rows. Composite primary keys do the enforcing: a question counts once, an option can be tried once, and a stage has one first solver.

```mermaid
erDiagram
  players ||--o{ asked : asks
  players ||--o{ guesses : makes
  players ||--o{ progress : earns
  players |o--o{ milestones : "first to solve"
  questions ||--o{ asked : "asked as"
  stages ||--|{ questions : has
  stages ||--o{ guesses : "guessed in"
  stages ||--o{ progress : "done in"
  stages ||--o| milestones : "first solved"
  suspects |o--o{ players : "accused by"
  suspects ||--o| config : "culprit"

  players {
    uuid id PK "auth user id"
    text nickname UK "unique, case-insensitive"
    timestamptz created_at
    text accused_suspect FK
    timestamptz accused_at
    timestamptz last_guess_at "3 s cooldown"
  }
  stages {
    int n PK "1 to 6"
    text intro
    text prompt
    jsonb options "key and label"
    text correct_key "never leaves the db before it is earned"
    text answer_label
  }
  questions {
    text id PK "s1q1 to s6q6"
    int stage FK
    int slot
    text character
    text question
    text answer "sent only when asked"
  }
  asked {
    uuid player_id PK, FK
    text question_id PK, FK
    timestamptz asked_at
  }
  guesses {
    uuid player_id PK, FK
    int stage PK, FK
    text option_key PK
    boolean is_correct
    timestamptz guessed_at
  }
  progress {
    uuid player_id PK, FK
    int stage PK, FK
    text status "solved or revealed"
    int points
    boolean first_solver
    timestamptz done_at
  }
  milestones {
    int stage PK, FK
    uuid first_solver_id FK
    timestamptz first_solved_at
  }
  suspects {
    text key PK
    text display_name
    text wrong_line
  }
  config {
    int id PK "single row"
    timestamptz opens_at
    timestamptz closes_at "the reveal time"
    text culprit FK "secret until the close"
    text reveal_text
    text epilogue_url
  }
```

## Realtime

Realtime is a doorbell, not a data feed. Broadcasts go out only on solves and accusations, never on questions, which keeps the room well under the Free plan's message limit. A message carries a nickname for the toast and nothing else. Browsers re-fetch through the functions, so a forged message changes nothing.

```mermaid
sequenceDiagram
  participant A as Browser A
  participant F as public functions
  participant T as private tables
  participant R as Realtime channel
  participant B as Browser B
  A->>F: guess(option)
  F->>T: check untried, 3 s cooldown, not accused
  F->>T: insert guess and progress
  F->>T: insert milestone on conflict do nothing
  F->>R: realtime.send(nickname, kind, stage), private
  F-->>A: correct, points, first solver?, next stage
  R-->>B: broadcast
  Note over B: toast, then re-fetch at most once per 2 s
  B->>F: leaderboard() and get_state()
  F-->>B: fresh board and progress chart
  Note over B: channel down? poll leaderboard every 5 s
```

The channel is private: a select policy on `realtime.messages` lets signed-in users listen on `case`, and there is no insert policy, so browsers can't send.

## The case clock

`closes_at` is one value in the `config` row. Nothing is switched off when it passes: the functions keep working, and the board ignores every row written after it.

| Function | Before the close | After the close |
|---|---|---|
| `leaderboard` | Milestone points only, plus a sealed mark on anyone who accused | Accusation points added; correct accusers first, then non-accusers, then wrong accusers in red. Frozen |
| `guess` | Scores and can win a first-solver bonus | Still works and writes rows, but nothing reaches the board and no first-solves are recorded |
| `reveal_stage` | Only once someone has cracked your current stage, for 0 points | Any stage, any time |
| `accuse` | The same sealed reply for every suspect | Verdict at once |
| `case_file`, `case_stats`, `case_archive` | Return nothing | The culprit and reveal, room statistics, the whole script |
| `join_game` | Open | Open: late visitors play a cold case |

## Anti-cheat

The players were a room of developers with dev tools open, so the design assumes every request is inspected and replayed.

| Someone tries to | What stops it |
|---|---|
| Read answers in the network tab or the bundle | Nothing is sent ahead of time. Answers arrive one at a time through `ask`; the correct option and the culprit never leave the database before the close |
| Query the tables with the public key | The tables are in `private`, which the Data API doesn't expose. RLS is on with no policies as a second lock |
| Read the script in the public repo | It was loaded through the database directly; the repo held a placeholder seed until the case closed |
| Spot a pattern in the answers | Option order was shuffled so the correct answer isn't always the same letter |
| See the ending early through an image | The epilogue image that gives the ending away was kept out of the repo and the app until the close |
| Skip ahead | Functions take no stage number |
| Write their own score | There's no write path from the browser; points exist only inside the functions |
| Ask all six questions | `ask` refuses a fourth in the same stage |
| Script the guesses | Each option once, −25 per miss, 3 s cooldown |
| Change or probe an accusation | Written once; the reply is identical for every suspect |
| Trigger the reveal by changing their clock | Only the database clock counts |
| Send fake realtime messages | Private channel, no insert policy, and messages only trigger a re-fetch |
| Put markup in a nickname | The server enforces length and characters; the client renders text only |
| Replay after the close to climb | The board counts only rows written before `closes_at` |
| Find a privileged key | Only the publishable client key exists in the project |

**Known gap:** a second anonymous account in a private window can burn guesses to learn answers. It can't farm the 300-point accusation, because nothing confirms the culprit before the close. GitHub sign-in would close the gap at the cost of a login step for voters.

## Build and deploy

```mermaid
flowchart LR
  Dev["Laptop<br/>Claude Code"] -- "git push" --> GH["GitHub, public<br/>code + placeholder seed"]
  GH -- "auto deploy" --> V["Vercel"]
  Dev -- "Supabase MCP server:<br/>migrations, SQL, advisors" --> DB[("Supabase<br/>private schema")]
  Dev -. "after the close:<br/>commit the real script" .-> GH
```

- Schema and functions: [`supabase/migrations/`](../supabase/migrations/). The full script: [`supabase/seed.sql`](../supabase/seed.sql) (spoilers, committed after the case closed).
- The function flow was tested inside a rolled-back transaction against the real data: budgets, cooldown, scoring, sealed accusation, the close, and refusals for anonymous callers and direct table reads.
- The Supabase security advisor flagged one real issue, a helper Supabase creates for automatic RLS that was callable over the API. Its execute grant was revoked. The remaining notices are the design working as intended.

Dashboard settings changed before play:

| Setting | Default | Set to |
|---|---|---|
| Anonymous sign-ins | Off | On |
| Anonymous sign-in rate limit | 30 per hour per IP | About 1,000, since the whole venue shares one IP |
| Default grants on new functions | `anon` and `authenticated` | Revoked; each function granted to `authenticated` |
| Exposed schemas | `public` | `public` only; `private` stays out |

## What I'd change next time

- **Win the first 10 seconds.** Hackathon voters skim dozens of apps, so the impression forms almost at once. A detective game gets good around stage 3; next time the first screen should already be the hook, playable in one tap.
- **Real accounts** (GitHub sign-in) to close the second-account gap.
- **SQL tests in the repo** (pgTAP) instead of a one-off transaction test.
