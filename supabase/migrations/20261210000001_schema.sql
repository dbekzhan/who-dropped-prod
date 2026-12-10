-- All game tables live in `private`, which the Data API does not expose.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.players (
  id uuid primary key,
  nickname text not null check (nickname ~ '^[A-Za-z0-9 _-]{2,20}$'),
  created_at timestamptz not null default now(),
  accused_suspect text,
  accused_at timestamptz,
  last_guess_at timestamptz
);
create unique index players_nickname_ci on private.players (lower(nickname));

create table private.stages (
  n int primary key check (n between 1 and 6),
  intro text not null,
  prompt text not null,
  options jsonb not null,
  correct_key text not null,
  answer_label text not null
);

create table private.questions (
  id text primary key,
  stage int not null references private.stages(n),
  slot int not null,
  character text not null,
  question text not null,
  answer text not null
);

create table private.asked (
  player_id uuid references private.players(id),
  question_id text references private.questions(id),
  asked_at timestamptz not null default now(),
  primary key (player_id, question_id)
);

create table private.guesses (
  player_id uuid references private.players(id),
  stage int references private.stages(n),
  option_key text,
  is_correct boolean not null,
  guessed_at timestamptz not null default now(),
  primary key (player_id, stage, option_key)
);

create table private.progress (
  player_id uuid references private.players(id),
  stage int references private.stages(n),
  status text not null check (status in ('solved','revealed')),
  points int not null default 0,
  first_solver boolean not null default false,
  done_at timestamptz not null default now(),
  primary key (player_id, stage)
);

create table private.milestones (
  stage int primary key references private.stages(n),
  first_solver_id uuid references private.players(id),
  first_solved_at timestamptz not null default now()
);

create table private.suspects (
  key text primary key,
  display_name text not null,
  wrong_line text not null
);

create table private.config (
  id int primary key default 1 check (id = 1),
  opens_at timestamptz,
  closes_at timestamptz not null,
  culprit text not null,
  reveal_text text not null,
  epilogue_url text
);

-- second lock: RLS on, no policies
do $$ declare t text; begin
  foreach t in array array['players','stages','questions','asked','guesses','progress','milestones','suspects','config'] loop
    execute format('alter table private.%I enable row level security', t);
  end loop;
end $$;

alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
