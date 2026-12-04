import { attachStartupBadges, loadStartupBadges } from "./badges";
import type { StartupBadges } from "./catalog";
import { STARTUP_COLUMNS } from "./catalog";
import { createClient } from "./supabase/server";
import type { Session } from "./session";
import {
  utcDate,
  utcWeekStart,
  type DailyBattle,
  type PublicWeeklyWinner,
  type WeeklyStanding,
  type WeeklyWinner,
} from "./battle-types";

const BATTLE_SELECT = `id, battle_date, likes_window_start, likes_window_end, selection_basis, status, winner_startup_id, total_votes, completed_at,
  candidates:daily_battle_candidates(id, position, likes_count, vote_count, startup:startups(${STARTUP_COLUMNS}))`;

export type BattlePageData = {
  today: string;
  weekStart: string;
  battle: DailyBattle | null;
  latestResult: DailyBattle | null;
  myVoteStartupId: string | null;
  myStartupId: string | null;
  standings: WeeklyStanding[];
  winners: WeeklyWinner[];
  badges: Map<string, StartupBadges>;
};

function normalizeBattle(row: unknown): DailyBattle | null {
  if (!row) return null;
  const battle = row as DailyBattle;
  return {
    ...battle,
    total_votes: Number(battle.total_votes ?? 0),
    candidates: (battle.candidates ?? [])
      .filter((candidate) => Boolean(candidate?.startup))
      .map((candidate) => ({
        ...candidate,
        position: Number(candidate.position),
        likes_count: Number(candidate.likes_count ?? 0),
        vote_count: Number(candidate.vote_count ?? 0),
        total_likes: Number(candidate.likes_count ?? 0),
      }))
      .sort((a, b) => a.position - b.position),
  };
}

function normalizeWinner(row: WeeklyWinner): WeeklyWinner {
  return {
    ...row,
    daily_wins: Number(row.daily_wins ?? 0),
    total_votes: Number(row.total_votes ?? 0),
  };
}

function withBadges(
  battle: DailyBattle | null,
  badges: Map<string, StartupBadges>,
  likes: Map<string, number>,
) {
  if (!battle) return null;
  return {
    ...battle,
    candidates: battle.candidates.map((candidate) => ({
      ...candidate,
      total_likes: likes.get(candidate.startup.id) ?? candidate.total_likes,
      startup: attachStartupBadges(candidate.startup, badges),
    })),
  };
}

// Live right-swipe totals. Falls back to an empty map (snapshot counts) if the RPC is missing.
async function loadLikeCounts(supabase: Session["supabase"], ids: string[]) {
  const likes = new Map<string, number>();
  if (ids.length === 0) return likes;
  const { data } = await supabase.rpc("startup_like_counts", { p_ids: ids });
  for (const row of (data ?? []) as { startup_id: string; likes: number }[]) {
    likes.set(row.startup_id, Number(row.likes ?? 0));
  }
  // Startups with no likes are absent from the result; report them as zero.
  if (data) for (const id of ids) if (!likes.has(id)) likes.set(id, 0);
  return likes;
}

// Runs the idempotent daily tick, then loads everything the battle page needs.
export async function loadBattlePage(session: Session): Promise<BattlePageData> {
  const { supabase, userId, role, ownCardId } = session;
  const today = utcDate();
  let battleId: string | null = null;

  const ensured = await supabase.rpc("ensure_startup_battle");
  if (!ensured.error && typeof ensured.data === "string") {
    battleId = ensured.data;
  }

  // If the RPC is unavailable (for example before the migration is applied),
  // still show a battle that already exists for today.
  if (!battleId) {
    const { data: existing } = await supabase
      .from("daily_battles")
      .select("id")
      .eq("battle_date", today)
      .maybeSingle();
    battleId = existing?.id ?? null;
  }

  const weekStart = utcWeekStart(today);
  const [battleRes, latestRes, standingsRes, winnersRes] = await Promise.all([
    battleId
      ? supabase.from("daily_battles").select(BATTLE_SELECT).eq("id", battleId).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase
      .from("daily_battles")
      .select(BATTLE_SELECT)
      .in("status", ["completed", "tie"])
      .order("battle_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("weekly_standings")
      .select(`week_start, daily_wins, total_votes, battles_played, startup:startups(${STARTUP_COLUMNS})`)
      .eq("week_start", weekStart)
      .order("daily_wins", { ascending: false })
      .order("total_votes", { ascending: false })
      .order("startup_id", { ascending: true }),
    supabase
      .from("weekly_winners")
      .select(
        "week_start, week_end, startup_id, startup_name, startup_pitch, startup_industry, startup_stage, daily_wins, total_votes, created_at",
      )
      .order("week_start", { ascending: false })
      .limit(8),
  ]);

  const battle = normalizeBattle(battleRes.data);
  const latestResult = normalizeBattle(latestRes.data);

  const rawStandings = (standingsRes.data ?? []) as unknown as WeeklyStanding[];
  const standings = rawStandings
    .filter((standing) => Boolean(standing.startup))
    .map((standing) => ({
      ...standing,
      daily_wins: Number(standing.daily_wins ?? 0),
      total_votes: Number(standing.total_votes ?? 0),
      battles_played: Number(standing.battles_played ?? 0),
      total_likes: 0,
    }));

  const winners = ((winnersRes.data ?? []) as unknown as WeeklyWinner[]).map(normalizeWinner);

  const ids = new Set<string>();
  for (const candidate of battle?.candidates ?? []) ids.add(candidate.startup.id);
  for (const candidate of latestResult?.candidates ?? []) ids.add(candidate.startup.id);
  for (const standing of standings) ids.add(standing.startup.id);
  const [badges, likes] = await Promise.all([
    loadStartupBadges(supabase, [...ids]),
    loadLikeCounts(supabase, [...ids]),
  ]);

  let myVoteStartupId: string | null = null;
  if (battle) {
    const { data: vote } = await supabase
      .from("battle_votes")
      .select("startup_id")
      .eq("battle_id", battle.id)
      .eq("voter_id", userId)
      .maybeSingle();
    myVoteStartupId = vote?.startup_id ?? null;
  }

  return {
    today: battle?.battle_date ?? today,
    weekStart: battle ? utcWeekStart(battle.battle_date) : weekStart,
    battle: withBadges(battle, badges, likes),
    latestResult: withBadges(latestResult, badges, likes),
    myVoteStartupId,
    myStartupId: role === "founder" ? ownCardId : null,
    standings: standings.map((standing) => ({
      ...standing,
      total_likes: likes.get(standing.startup.id) ?? 0,
      startup: attachStartupBadges(standing.startup, badges),
    })),
    winners,
    badges,
  };
}

// Minimal public projection used by the landing page. Returns null when no
// weekly winner exists yet or Supabase is not configured.
export async function getPublicWeeklyWinner(): Promise<PublicWeeklyWinner | null> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.rpc("public_weekly_winner");
    if (!data) return null;
    const winner = data as PublicWeeklyWinner;
    return {
      ...winner,
      daily_wins: Number(winner.daily_wins ?? 0),
      total_votes: Number(winner.total_votes ?? 0),
    };
  } catch {
    return null;
  }
}
