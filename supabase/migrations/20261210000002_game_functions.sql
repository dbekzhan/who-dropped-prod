-- The ten public functions are the only way into the game data.
-- All are security definer with an empty search_path; execute is granted to `authenticated` only.

-- helpers (private, unreachable from the API)
create or replace function private.cutoff() returns timestamptz language sql stable set search_path = '' as $$
  select coalesce((select closes_at from private.config where id = 1), 'infinity'::timestamptz)
$$;

-- a player's stage is never stored: it is one more than their progress rows
create or replace function private.stage_of(uid uuid) returns int language sql stable set search_path = '' as $$
  select 1 + count(*)::int from private.progress where player_id = uid
$$;

create or replace function private.state(uid uuid) returns jsonb language plpgsql stable set search_path = '' as $$
declare
  cfg private.config; p private.players; st int; cur jsonb; base jsonb; sus jsonb;
begin
  select * into cfg from private.config where id = 1;
  select * into p from private.players where id = uid;
  sus := (select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'name', s.display_name) order by s.key), '[]'::jsonb) from private.suspects s);
  base := jsonb_build_object(
    'opens_at', cfg.opens_at, 'closes_at', cfg.closes_at, 'server_time', now(),
    'closed', now() >= private.cutoff(), 'suspects', sus,
    'room', (select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'first_solver', pl.nickname, 'first_solved_at', m.first_solved_at) order by s.n), '[]'::jsonb)
             from private.stages s left join private.milestones m on m.stage = s.n left join private.players pl on pl.id = m.first_solver_id));
  if p.id is null then
    return base || jsonb_build_object('joined', false, 'nickname', null, 'score', 0, 'accused', false, 'stage', 1,
      'finished', false, 'current', null, 'done', '[]'::jsonb);
  end if;
  st := private.stage_of(uid);
  if st <= 6 then
    select jsonb_build_object(
      'n', s.n, 'intro', s.intro, 'prompt', s.prompt, 'options', s.options,
      'tried', (select coalesce(jsonb_agg(g.option_key), '[]'::jsonb) from private.guesses g where g.player_id = uid and g.stage = s.n),
      'questions', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'character', q.character, 'question', q.question,
                      'answer', case when a.question_id is not null then q.answer end) order by q.slot), '[]'::jsonb)
                    from private.questions q left join private.asked a on a.question_id = q.id and a.player_id = uid where q.stage = s.n),
      'questions_left', 3 - (select count(*)::int from private.asked a join private.questions q on q.id = a.question_id where a.player_id = uid and q.stage = s.n),
      'cracked_by', (select pl.nickname from private.milestones m join private.players pl on pl.id = m.first_solver_id where m.stage = s.n))
    into cur from private.stages s where s.n = st;
  end if;
  return base || jsonb_build_object(
    'joined', true, 'nickname', p.nickname, 'accused', p.accused_at is not null, 'stage', st, 'finished', st > 6, 'current', cur,
    'score', (select coalesce(sum(points), 0)::int from private.progress where player_id = uid),
    'done', (select coalesce(jsonb_agg(jsonb_build_object('n', s.n, 'prompt', s.prompt, 'answer_label', s.answer_label, 'status', pr.status, 'points', pr.points) order by s.n), '[]'::jsonb)
             from private.progress pr join private.stages s on s.n = pr.stage where pr.player_id = uid));
end $$;

create or replace function private.me(lock boolean default true) returns private.players language plpgsql set search_path = '' as $$
declare p private.players;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if lock then select * into p from private.players where id = auth.uid() for update;
  else select * into p from private.players where id = auth.uid(); end if;
  if p.id is null then raise exception 'Join the game first'; end if;
  return p;
end $$;

create or replace function private.ping(payload jsonb, ev text) returns void language plpgsql set search_path = '' as $$
begin
  perform realtime.send(payload, ev, 'case', true);
exception when others then null; -- a broadcast failure must never fail a move
end $$;

-- public API
create or replace function public.join_game(p_nickname text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare nick text := btrim(coalesce(p_nickname, ''));
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if exists (select 1 from private.players where id = auth.uid()) then return private.state(auth.uid()); end if;
  if nick !~ '^[A-Za-z0-9 _-]{2,20}$' then
    raise exception 'Nickname must be 2 to 20 letters, digits, spaces, hyphens or underscores';
  end if;
  begin
    insert into private.players (id, nickname) values (auth.uid(), nick);
  exception when unique_violation then raise exception 'That nickname is taken';
  end;
  return private.state(auth.uid());
end $$;

create or replace function public.get_state() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  return private.state(auth.uid());
end $$;

create or replace function public.ask(p_question_id text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p private.players := private.me(); q private.questions; st int := private.stage_of(p.id);
begin
  if p.accused_at is not null and now() < private.cutoff() then raise exception 'Your investigation is over'; end if;
  select * into q from private.questions where id = p_question_id;
  if q.id is null or q.stage <> st then raise exception 'That question is not in your current stage'; end if;
  if not exists (select 1 from private.asked where player_id = p.id and question_id = q.id) then
    if (select count(*) from private.asked a join private.questions x on x.id = a.question_id where a.player_id = p.id and x.stage = st) >= 3 then
      raise exception 'You have used your three questions for this stage';
    end if;
    insert into private.asked (player_id, question_id) values (p.id, q.id);
  end if;
  return jsonb_build_object('answer', q.answer, 'state', private.state(p.id));
end $$;

create or replace function public.guess(p_option_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p private.players := private.me(); st int := private.stage_of(p.id); s private.stages;
  closed boolean := now() >= private.cutoff(); ok boolean; pts int; first boolean := false; rc int;
begin
  if p.accused_at is not null and not closed then raise exception 'Your investigation is over'; end if;
  if st > 6 then raise exception 'All six facts are locked. Make your accusation.'; end if;
  if p.last_guess_at > now() - interval '3 seconds' then raise exception 'Wait 3 seconds between guesses'; end if;
  select * into s from private.stages where n = st;
  if not exists (select 1 from jsonb_array_elements(s.options) o where o->>'key' = p_option_key) then raise exception 'Unknown option'; end if;
  if exists (select 1 from private.guesses where player_id = p.id and stage = st and option_key = p_option_key) then
    raise exception 'You already tried that option';
  end if;
  ok := p_option_key = s.correct_key;
  update private.players set last_guess_at = now() where id = p.id;
  insert into private.guesses (player_id, stage, option_key, is_correct) values (p.id, st, p_option_key, ok);
  if not ok then
    return jsonb_build_object('correct', false, 'points', 0, 'first', false, 'state', private.state(p.id));
  end if;
  pts := greatest(100 - 25 * (select count(*)::int from private.guesses where player_id = p.id and stage = st and not is_correct), 0);
  if not closed then
    -- the primary key on stage settles races for first solver
    insert into private.milestones (stage, first_solver_id) values (st, p.id) on conflict do nothing;
    get diagnostics rc = row_count;
    first := rc > 0;
  end if;
  if first then pts := pts + 50; end if;
  insert into private.progress (player_id, stage, status, points, first_solver) values (p.id, st, 'solved', pts, first);
  if not closed then perform private.ping(jsonb_build_object('nickname', p.nickname, 'kind', 'solve', 'stage', st), 'solve'); end if;
  return jsonb_build_object('correct', true, 'points', pts, 'first', first, 'state', private.state(p.id));
end $$;

create or replace function public.reveal_stage() returns jsonb language plpgsql security definer set search_path = '' as $$
declare p private.players := private.me(); st int := private.stage_of(p.id); closed boolean := now() >= private.cutoff(); lbl text;
begin
  if p.accused_at is not null and not closed then raise exception 'Your investigation is over'; end if;
  if st > 6 then raise exception 'All six facts are locked'; end if;
  if not closed and not exists (select 1 from private.milestones where stage = st) then
    raise exception 'Nobody in the room has cracked this stage yet';
  end if;
  insert into private.progress (player_id, stage, status, points) values (p.id, st, 'revealed', 0);
  select answer_label into lbl from private.stages where n = st;
  return jsonb_build_object('answer_label', lbl, 'state', private.state(p.id));
end $$;

create or replace function public.accuse(p_suspect_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p private.players := private.me(); cfg private.config; line text;
begin
  if p.accused_at is not null then raise exception 'You have already made your accusation'; end if;
  select wrong_line into line from private.suspects where key = p_suspect_key;
  if line is null then raise exception 'Unknown suspect'; end if;
  update private.players set accused_suspect = p_suspect_key, accused_at = now() where id = p.id;
  if now() < private.cutoff() then
    perform private.ping(jsonb_build_object('nickname', p.nickname, 'kind', 'accuse', 'stage', null), 'accuse');
    return jsonb_build_object('sealed', true, 'correct', null, 'verdict', null, 'state', private.state(p.id));
  end if;
  select * into cfg from private.config where id = 1;
  return jsonb_build_object('sealed', false, 'correct', p_suspect_key = cfg.culprit, 'verdict', line, 'state', private.state(p.id));
end $$;

-- final points are computed on read; only rows written before closes_at count
create or replace function public.leaderboard() returns jsonb language plpgsql security definer set search_path = '' as $$
declare cut timestamptz := private.cutoff(); closed boolean := now() >= cut; culprit text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select c.culprit into culprit from private.config c where id = 1;
  return jsonb_build_object('closed', closed, 'closes_at', nullif(cut, 'infinity'), 'rows', (
    with b as (
      select pl.id, pl.nickname,
        (select count(*)::int from private.progress pr where pr.player_id = pl.id and pr.done_at < cut) as stages_done,
        (select coalesce(sum(pr.points), 0)::int from private.progress pr where pr.player_id = pl.id and pr.done_at < cut) as pts,
        (pl.accused_at is not null and pl.accused_at < cut) as sealed,
        case when closed and pl.accused_at < cut then case when pl.accused_suspect = culprit then 'correct' else 'wrong' end end as verdict
      from private.players pl where pl.created_at < cut
    ), f as (
      select *, pts + case when verdict = 'correct' then 300 + 75 * (6 - stages_done) else 0 end as points,
        case verdict when 'correct' then 0 when 'wrong' then 2 else 1 end as grp
      from b
    )
    select coalesce(jsonb_agg(jsonb_build_object('rank', rk, 'nickname', nickname, 'stages_done', stages_done, 'points', points,
             'sealed', sealed, 'verdict', verdict, 'is_me', id = auth.uid()) order by rk), '[]'::jsonb)
    from (select f.*, row_number() over (order by case when closed then grp else 0 end, points desc, stages_done desc, nickname) as rk from f) r));
end $$;

create or replace function public.case_file() returns jsonb language plpgsql security definer set search_path = '' as $$
declare cfg private.config; mine text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if now() < private.cutoff() then return null; end if;
  select * into cfg from private.config where id = 1;
  select s.wrong_line into mine from private.players p join private.suspects s on s.key = p.accused_suspect where p.id = auth.uid();
  return jsonb_build_object('culprit_key', cfg.culprit, 'culprit_name', (select display_name from private.suspects where key = cfg.culprit),
    'reveal_text', cfg.reveal_text, 'my_verdict', mine, 'epilogue_url', cfg.epilogue_url);
end $$;

create or replace function public.case_stats() returns jsonb language plpgsql security definer set search_path = '' as $$
declare cut timestamptz := private.cutoff(); culprit text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if now() < cut then return null; end if;
  select c.culprit into culprit from private.config c where id = 1;
  return jsonb_build_object(
    'players', (select count(*)::int from private.players where created_at < cut),
    'finishers', (select count(*)::int from (select player_id from private.progress where done_at < cut group by player_id having count(*) = 6) x),
    'accusations', (select coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'name', s.display_name,
        'count', (select count(*)::int from private.players p where p.accused_suspect = s.key and p.accused_at < cut)) order by s.key), '[]'::jsonb) from private.suspects s),
    'share_correct', (select round(avg(case when accused_suspect = culprit then 1.0 else 0 end), 3) from private.players where accused_at < cut),
    'wrong_per_stage', (select jsonb_agg(jsonb_build_object('n', s.n, 'count',
        (select count(*)::int from private.guesses g where g.stage = s.n and not g.is_correct and g.guessed_at < cut)) order by s.n) from private.stages s),
    'first_solvers', (select jsonb_agg(jsonb_build_object('n', s.n, 'nickname', pl.nickname, 'at', m.first_solved_at) order by s.n)
        from private.stages s left join private.milestones m on m.stage = s.n left join private.players pl on pl.id = m.first_solver_id),
    'cold_plays', (select count(distinct player_id)::int from private.guesses where guessed_at >= cut));
end $$;

create or replace function public.case_archive() returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if now() < private.cutoff() then return null; end if;
  return (select jsonb_agg(jsonb_build_object('n', s.n, 'intro', s.intro, 'prompt', s.prompt, 'options', s.options,
      'correct_key', s.correct_key, 'answer_label', s.answer_label, 'first_solver', pl.nickname, 'first_solved_at', m.first_solved_at,
      'questions', (select jsonb_agg(jsonb_build_object('id', q.id, 'character', q.character, 'question', q.question, 'answer', q.answer) order by q.slot)
                    from private.questions q where q.stage = s.n)) order by s.n)
    from private.stages s left join private.milestones m on m.stage = s.n left join private.players pl on pl.id = m.first_solver_id);
end $$;

-- grants: only signed-in (incl. anonymous) users may call the ten functions
do $$ declare f text; begin
  foreach f in array array['join_game(text)','get_state()','ask(text)','guess(text)','reveal_stage()','accuse(text)','leaderboard()','case_file()','case_stats()','case_archive()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke all on all functions in schema private from public, anon, authenticated;

-- Supabase's auto-RLS event-trigger helper must not be callable over the API
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- realtime: browsers may listen on the private 'case' channel but never send
create policy "listen on case" on realtime.messages for select to authenticated using (realtime.topic() = 'case');
