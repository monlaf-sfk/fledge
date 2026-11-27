-- Startup of the Week: daily startup battles, votes, weekly standings and historical winners.
--
-- Timezone: every date boundary is UTC. A battle for date D uses the right swipes
-- (action = 'interested' on a startup) received during the previous UTC day D-1.
-- That is the only coherent way to have a full day of swipe data ready when voting
-- opens. Voting for battle D is open during D (UTC) and closes at 00:00 UTC.
--
-- Nothing is scheduled inside Postgres. ensure_startup_battle() is idempotent and
-- is called by the battle page and by the daily Vercel cron: it finalizes every
-- past open battle, crowns finished weeks and creates today's battle if needed.

create type public.battle_status as enum ('open', 'completed', 'tie');

-- ---------------------------------------------------------------- daily battles
create table public.daily_battles (
  id                 uuid primary key default gen_random_uuid(),
  battle_date        date not null unique,                 -- voting day, UTC
  likes_window_start timestamptz not null,                  -- swipe window used to pick candidates
  likes_window_end   timestamptz not null,
  selection_basis    text not null default 'daily'
                     check (selection_basis in ('daily', 'week', 'all_time', 'bootstrap')),
  status             public.battle_status not null default 'open',
  winner_startup_id  uuid references public.startups (id) on delete set null,
  total_votes        integer not null default 0 check (total_votes >= 0),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  completed_at       timestamptz,
  check (likes_window_end > likes_window_start)
);

create table public.daily_battle_candidates (
  id          uuid primary key default gen_random_uuid(),
  battle_id   uuid not null references public.daily_battles (id) on delete cascade,
  startup_id  uuid not null references public.startups (id) on delete cascade,
  position    smallint not null check (position in (1, 2)),
  likes_count integer not null default 0 check (likes_count >= 0),
  vote_count  integer not null default 0 check (vote_count >= 0),
  unique (battle_id, startup_id),
  unique (battle_id, position)
);
create index daily_battle_candidates_startup_idx on public.daily_battle_candidates (startup_id);

-- One row per voter per battle. The unique constraint is the database-level
-- guarantee behind "one vote per user per daily battle".
create table public.battle_votes (
  id           uuid primary key default gen_random_uuid(),
  battle_id    uuid not null references public.daily_battles (id) on delete cascade,
  candidate_id uuid not null references public.daily_battle_candidates (id) on delete cascade,
  startup_id   uuid not null references public.startups (id) on delete cascade,
  voter_id     uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (battle_id, voter_id)
);
create index battle_votes_candidate_idx on public.battle_votes (candidate_id);
create index battle_votes_voter_idx on public.battle_votes (voter_id);

-- --------------------------------------------------------- weekly competition
-- Rows are keyed by the Monday of the UTC week, so a new week starts from zero
-- automatically while previous weeks stay available for history.
create table public.weekly_standings (
  week_start     date not null,
  startup_id     uuid not null references public.startups (id) on delete cascade,
  daily_wins     integer not null default 0 check (daily_wins >= 0),
  total_votes    integer not null default 0 check (total_votes >= 0),
  battles_played integer not null default 0 check (battles_played >= 0),
  updated_at     timestamptz not null default now(),
  primary key (week_start, startup_id)
);
create index weekly_standings_rank_idx
  on public.weekly_standings (week_start, daily_wins desc, total_votes desc);

-- Historical weekly winners are snapshotted so deleting a startup never erases
-- the record of a past win.
create table public.weekly_winners (
  week_start       date primary key,
  week_end         date not null,
  startup_id       uuid references public.startups (id) on delete set null,
  startup_name     text not null,
  startup_pitch    text not null default '',
  startup_industry text not null default '',
  startup_stage    public.startup_stage,
  daily_wins       integer not null check (daily_wins >= 0),
  total_votes      integer not null check (total_votes >= 0),
  created_at       timestamptz not null default now(),
  check (week_end >= week_start)
);

-- The swipe query used to pick candidates: right swipes received by startups.
create index if not exists swipes_startup_interested_updated_idx
  on public.swipes (startup_id, updated_at)
  where action = 'interested'::public.swipe_action and startup_id is not null;

-- ------------------------------------------------------------ candidate picker
-- Top startups by right swipes in [p_from, p_to). Ties are broken deterministically
-- by the startup's creation time, then id.
create or replace function public.top_startups_by_likes(
  p_from  timestamptz,
  p_to    timestamptz,
  p_limit integer default 2
)
returns table (startup_id uuid, likes bigint, created_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select w.startup_id, count(*)::bigint as likes, min(s.created_at) as created_at
  from public.swipes w
  join public.startups s on s.id = w.startup_id
  where w.action = 'interested'
    and w.startup_id is not null
    and w.updated_at >= p_from
    and w.updated_at < p_to
  group by w.startup_id
  order by count(*) desc, min(s.created_at) asc, w.startup_id
  limit greatest(p_limit, 0);
$$;

-- -------------------------------------------------------------- vote validation
-- Defense in depth: the RPC below validates too, but a future insert path cannot
-- bypass these rules.
create or replace function public.validate_battle_vote()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_status    public.battle_status;
  v_owner     uuid;
  v_candidate record;
begin
  select b.status into v_status from public.daily_battles b where b.id = new.battle_id;
  if v_status is null or v_status <> 'open' then
    raise exception 'battle_closed' using errcode = '23514';
  end if;

  select * into v_candidate
  from public.daily_battle_candidates c
  where c.id = new.candidate_id
    and c.battle_id = new.battle_id
    and c.startup_id = new.startup_id;
  if not found then
    raise exception 'invalid_candidate' using errcode = '23514';
  end if;

  select s.owner_id into v_owner from public.startups s where s.id = new.startup_id;
  if v_owner = new.voter_id then
    raise exception 'own_startup' using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger validate_battle_vote
  before insert on public.battle_votes
  for each row execute function public.validate_battle_vote();

-- Keep the denormalised counters and the live weekly vote total in one place.
create or replace function public.handle_battle_vote()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_week_start date;
begin
  select date_trunc('week', b.battle_date)::date into v_week_start
  from public.daily_battles b where b.id = new.battle_id;

  insert into public.weekly_standings as ws (week_start, startup_id, total_votes)
  values (v_week_start, new.startup_id, 1)
  on conflict (week_start, startup_id) do update
    set total_votes = ws.total_votes + 1,
        updated_at = now();

  update public.daily_battle_candidates
    set vote_count = vote_count + 1
    where id = new.candidate_id;

  update public.daily_battles
    set total_votes = total_votes + 1, updated_at = now()
    where id = new.battle_id;

  return new;
end;
$$;

create trigger on_battle_vote
  after insert on public.battle_votes
  for each row execute function public.handle_battle_vote();

-- -------------------------------------------------------------- daily finalizer
create or replace function public.finalize_daily_battle(p_battle_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_battle    public.daily_battles%rowtype;
  v_candidate record;
  v_total     integer;
  v_max       integer;
  v_top_count integer;
  v_winner    uuid;
  v_status    public.battle_status;
  v_week_start date;
begin
  select * into v_battle
  from public.daily_battles
  where id = p_battle_id
  for update;

  if not found or v_battle.status <> 'open' then
    return;
  end if;

  select coalesce(sum(c.vote_count), 0)::int, coalesce(max(c.vote_count), 0)::int
    into v_total, v_max
  from public.daily_battle_candidates c
  where c.battle_id = p_battle_id;

  select count(*)::int into v_top_count
  from public.daily_battle_candidates c
  where c.battle_id = p_battle_id and c.vote_count = v_max;

  if v_max > 0 and v_top_count = 1 then
    select c.startup_id into v_winner
    from public.daily_battle_candidates c
    where c.battle_id = p_battle_id and c.vote_count = v_max
    limit 1;
    v_status := 'completed'::public.battle_status;
  else
    v_winner := null;
    v_status := 'tie'::public.battle_status;
  end if;

  update public.daily_battles
    set status = v_status,
        winner_startup_id = v_winner,
        total_votes = v_total,
        completed_at = now(),
        updated_at = now()
    where id = p_battle_id;

  v_week_start := date_trunc('week', v_battle.battle_date)::date;

  -- Votes already incremented total_votes live in handle_battle_vote().
  -- Here we only add the point for a win and count the battle as played.
  for v_candidate in
    select c.startup_id
    from public.daily_battle_candidates c
    where c.battle_id = p_battle_id
  loop
    insert into public.weekly_standings as ws (week_start, startup_id, daily_wins, total_votes, battles_played)
    values (
      v_week_start,
      v_candidate.startup_id,
      case when v_candidate.startup_id = v_winner then 1 else 0 end,
      0,
      1
    )
    on conflict (week_start, startup_id) do update
      set daily_wins = ws.daily_wins
                       + case when excluded.daily_wins > 0 then 1 else 0 end,
          battles_played = ws.battles_played + 1,
          updated_at = now();
  end loop;
end;
$$;

-- -------------------------------------------------------------- weekly finalizer
create or replace function public.finalize_week(p_week_start date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_top     record;
  v_startup record;
begin
  if exists (select 1 from public.weekly_winners w where w.week_start = p_week_start) then
    return;
  end if;

  select ws.startup_id, ws.daily_wins, ws.total_votes
    into v_top
  from public.weekly_standings ws
  where ws.week_start = p_week_start
  order by ws.daily_wins desc, ws.total_votes desc, ws.startup_id
  limit 1;

  if not found then
    return;
  end if;

  -- A week with no wins and no votes has no winner.
  if v_top.daily_wins = 0 and v_top.total_votes = 0 then
    return;
  end if;

  select s.name, s.pitch, s.industry, s.stage
    into v_startup
  from public.startups s
  where s.id = v_top.startup_id;

  insert into public.weekly_winners (
    week_start, week_end, startup_id, startup_name, startup_pitch,
    startup_industry, startup_stage, daily_wins, total_votes
  )
  values (
    p_week_start,
    p_week_start + 6,
    v_top.startup_id,
    coalesce(v_startup.name, ''),
    coalesce(v_startup.pitch, ''),
    coalesce(v_startup.industry, ''),
    v_startup.stage,
    v_top.daily_wins,
    v_top.total_votes
  )
  on conflict (week_start) do nothing;
end;
$$;

-- ------------------------------------------------------------------ daily tick
-- Idempotent: finalize old battles, crown finished weeks, create today's battle.
-- Returns today's battle id (or null when there are fewer than two startups).
create or replace function public.ensure_startup_battle()
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_today       date := (now() at time zone 'utc')::date;
  v_battle_id   uuid;
  v_battle      record;
  v_week        record;
  v_window_start timestamptz;
  v_window_end  timestamptz;
  v_basis       text;
  v_ids         uuid[];
  v_likes       bigint[];
  v_attempt     integer;
begin
  -- Close every battle whose voting day has passed.
  for v_battle in
    select b.id
    from public.daily_battles b
    where b.status = 'open' and b.battle_date < v_today
    order by b.battle_date
    for update
  loop
    perform public.finalize_daily_battle(v_battle.id);
  end loop;

  -- Crown finished weeks that have standings but no winner yet.
  for v_week in
    select distinct ws.week_start
    from public.weekly_standings ws
    left join public.weekly_winners ww on ww.week_start = ws.week_start
    where ww.week_start is null
      and ws.week_start < date_trunc('week', v_today)::date
    order by ws.week_start
  loop
    perform public.finalize_week(v_week.week_start);
  end loop;

  select b.id into v_battle_id
  from public.daily_battles b
  where b.battle_date = v_today;

  if v_battle_id is not null then
    return v_battle_id;
  end if;

  v_window_end := (v_today::timestamp at time zone 'utc');

  -- Prefer the previous complete UTC day. If the product is too young to have
  -- two liked startups, widen the window; the last fallback keeps the feature
  -- usable on a fresh deployment without inventing swipe data.
  for v_attempt in 1..4 loop
    if v_attempt = 1 then
      v_window_start := v_window_end - interval '1 day';
      v_basis := 'daily';
    elsif v_attempt = 2 then
      v_window_start := v_window_end - interval '7 days';
      v_basis := 'week';
    elsif v_attempt = 3 then
      v_window_start := '1970-01-01 00:00:00+00'::timestamptz;
      v_basis := 'all_time';
    else
      v_window_start := v_window_end - interval '1 day';
      v_basis := 'bootstrap';
    end if;

    if v_attempt < 4 then
      select array_agg(x.startup_id order by x.likes desc, x.created_at asc, x.startup_id),
             array_agg(x.likes order by x.likes desc, x.created_at asc, x.startup_id)
        into v_ids, v_likes
      from public.top_startups_by_likes(v_window_start, v_window_end, 2) x;
    else
      select array_agg(s.id order by s.created_at asc, s.id)
        into v_ids
      from (
        select id, created_at
        from public.startups
        order by created_at asc, id
        limit 2
      ) s;
      v_likes := array[0::bigint, 0::bigint];
    end if;

    exit when coalesce(array_length(v_ids, 1), 0) >= 2;
  end loop;

  if coalesce(array_length(v_ids, 1), 0) < 2 then
    return null;
  end if;

  insert into public.daily_battles (battle_date, likes_window_start, likes_window_end, selection_basis)
  values (v_today, v_window_start, v_window_end, v_basis)
  on conflict (battle_date) do nothing
  returning id into v_battle_id;

  if v_battle_id is null then
    select b.id into v_battle_id
    from public.daily_battles b
    where b.battle_date = v_today;
    return v_battle_id;
  end if;

  insert into public.daily_battle_candidates (battle_id, startup_id, position, likes_count)
  values
    (v_battle_id, v_ids[1], 1, coalesce(v_likes[1], 0)::int),
    (v_battle_id, v_ids[2], 2, coalesce(v_likes[2], 0)::int)
  on conflict do nothing;

  return v_battle_id;
end;
$$;

-- --------------------------------------------------------------------- voting
create or replace function public.cast_battle_vote(p_battle_id uuid, p_startup_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_battle    public.daily_battles%rowtype;
  v_candidate public.daily_battle_candidates%rowtype;
  v_owner     uuid;
  v_total     integer;
  v_candidates jsonb;
begin
  if v_uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;

  select * into v_battle
  from public.daily_battles b
  where b.id = p_battle_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'battle_not_found');
  end if;
  if v_battle.status <> 'open' or v_battle.battle_date <> (now() at time zone 'utc')::date then
    return jsonb_build_object('ok', false, 'error', 'battle_closed');
  end if;

  select * into v_candidate
  from public.daily_battle_candidates c
  where c.battle_id = p_battle_id and c.startup_id = p_startup_id;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_a_candidate');
  end if;

  select s.owner_id into v_owner from public.startups s where s.id = p_startup_id;
  if v_owner = v_uid then
    return jsonb_build_object('ok', false, 'error', 'own_startup');
  end if;

  begin
    insert into public.battle_votes (battle_id, candidate_id, startup_id, voter_id)
    values (p_battle_id, v_candidate.id, p_startup_id, v_uid);
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'already_voted');
    when check_violation then
      return jsonb_build_object('ok', false, 'error', 'vote_rejected');
  end;

  select coalesce(sum(c.vote_count), 0)::int into v_total
  from public.daily_battle_candidates c
  where c.battle_id = p_battle_id;

  select jsonb_agg(
           jsonb_build_object(
             'startup_id', c.startup_id,
             'vote_count', c.vote_count,
             'percentage', case
               when v_total > 0 then round(c.vote_count::numeric * 100 / v_total, 1)
               else 0
             end
           )
           order by c.position
         )
    into v_candidates
  from public.daily_battle_candidates c
  where c.battle_id = p_battle_id;

  return jsonb_build_object(
    'ok', true,
    'battle_id', p_battle_id,
    'voted_startup_id', p_startup_id,
    'total_votes', v_total,
    'candidates', coalesce(v_candidates, '[]'::jsonb)
  );
end;
$$;

-- Public, minimal projection for the landing page. No access to startup rows.
create or replace function public.public_weekly_winner()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select to_jsonb(w)
  from (
    select week_start, week_end, startup_id, startup_name, startup_pitch,
           startup_industry, startup_stage, daily_wins, total_votes
    from public.weekly_winners
    order by week_start desc
    limit 1
  ) w;
$$;

-- ------------------------------------------------------------------------ RLS
alter table public.daily_battles           enable row level security;
alter table public.daily_battle_candidates enable row level security;
alter table public.battle_votes            enable row level security;
alter table public.weekly_standings        enable row level security;
alter table public.weekly_winners          enable row level security;

create policy daily_battles_read on public.daily_battles
  for select to authenticated using (true);
create policy daily_battle_candidates_read on public.daily_battle_candidates
  for select to authenticated using (true);
create policy battle_votes_read on public.battle_votes
  for select to authenticated using (voter_id = auth.uid());
create policy weekly_standings_read on public.weekly_standings
  for select to authenticated using (true);
create policy weekly_winners_read on public.weekly_winners
  for select to authenticated using (true);

-- Clients read only. Every write goes through the security-definer functions above.
revoke all on public.daily_battles, public.daily_battle_candidates, public.battle_votes,
  public.weekly_standings, public.weekly_winners
  from public, anon, authenticated;
grant select on public.daily_battles, public.daily_battle_candidates, public.battle_votes,
  public.weekly_standings, public.weekly_winners
  to authenticated;

-- Badge lookup for startup cards (Daily Winner / Startup of the Week).
create or replace view public.startup_battle_badges
with (security_invoker = true) as
select
  s.id as startup_id,
  count(distinct b.id) as daily_wins,
  count(distinct w.week_start) as weekly_wins,
  max(b.battle_date) as last_daily_win,
  max(w.week_end) as last_weekly_win
from public.startups s
left join public.daily_battles b on b.winner_startup_id = s.id
left join public.weekly_winners w on w.startup_id = s.id
group by s.id;

revoke all on public.startup_battle_badges from public, anon, authenticated;
grant select on public.startup_battle_badges to authenticated;

-- -------------------------------------------------------------- function grants
revoke all on function public.top_startups_by_likes(timestamptz, timestamptz, integer)
  from public, anon, authenticated;
revoke all on function public.validate_battle_vote() from public, anon, authenticated;
revoke all on function public.handle_battle_vote() from public, anon, authenticated;
revoke all on function public.finalize_daily_battle(uuid) from public, anon, authenticated;
revoke all on function public.finalize_week(date) from public, anon, authenticated;

-- The page and the daily cron both call this; it writes only battle rows.
revoke all on function public.ensure_startup_battle() from public, anon, authenticated;
grant execute on function public.ensure_startup_battle() to anon, authenticated;

revoke all on function public.cast_battle_vote(uuid, uuid) from public, anon, authenticated;
grant execute on function public.cast_battle_vote(uuid, uuid) to authenticated;

revoke all on function public.public_weekly_winner() from public, anon, authenticated;
grant execute on function public.public_weekly_winner() to anon, authenticated;
