-- Repair persisted Startup Battle history.
--
-- weekly_standings is a derived table: one row per (week, startup) with the number
-- of daily wins, all votes and battles played. Older finalizations could leave a
-- completed daily battle in daily_battles while its win was missing from
-- weekly_standings, so a crowned weekly winner showed 0 daily wins.
--
-- This migration rebuilds the derived rows from the source-of-truth battle rows and
-- recomputes past weekly winners. It is safe to run on a database that is already
-- correct: every row is regenerated from the same completed battles.

-- Rebuild standings for every battle that already exists. Open battles are included
-- so their live votes stay in the current week's leaderboard; only completed/tie
-- battles count as played, and only a completed winner earns a daily win.
delete from public.weekly_standings;

insert into public.weekly_standings (
  week_start,
  startup_id,
  daily_wins,
  total_votes,
  battles_played,
  updated_at
)
select
  date_trunc('week', b.battle_date)::date as week_start,
  c.startup_id,
  count(*) filter (
    where b.status = 'completed' and b.winner_startup_id = c.startup_id
  )::int as daily_wins,
  coalesce(sum(c.vote_count), 0)::int as total_votes,
  count(*) filter (where b.status in ('completed', 'tie'))::int as battles_played,
  now()
from public.daily_battle_candidates c
join public.daily_battles b on b.id = c.battle_id
group by 1, 2;

-- Recompute the weekly winner for every finished week from the repaired standings.
-- Existing snapshots for weeks whose startups were deleted have no standings and are
-- intentionally left untouched, so historical winners survive deletion.
with ranked as (
  select
    ws.week_start,
    ws.startup_id,
    ws.daily_wins,
    ws.total_votes,
    row_number() over (
      partition by ws.week_start
      order by ws.daily_wins desc, ws.total_votes desc, ws.startup_id
    ) as rn
  from public.weekly_standings ws
  where ws.week_start < date_trunc('week', (now() at time zone 'utc')::date)::date
),
top as (
  select r.*, s.name, s.pitch, s.industry, s.stage
  from ranked r
  left join public.startups s on s.id = r.startup_id
  where r.rn = 1
    and (r.daily_wins > 0 or r.total_votes > 0)
)
insert into public.weekly_winners (
  week_start, week_end, startup_id, startup_name, startup_pitch,
  startup_industry, startup_stage, daily_wins, total_votes
)
select
  t.week_start,
  t.week_start + 6,
  t.startup_id,
  coalesce(t.name, ''),
  coalesce(t.pitch, ''),
  coalesce(t.industry, ''),
  t.stage,
  t.daily_wins,
  t.total_votes
from top t
on conflict (week_start) do update set
  week_end = excluded.week_end,
  startup_id = excluded.startup_id,
  startup_name = excluded.startup_name,
  startup_pitch = excluded.startup_pitch,
  startup_industry = excluded.startup_industry,
  startup_stage = excluded.startup_stage,
  daily_wins = excluded.daily_wins,
  total_votes = excluded.total_votes;
