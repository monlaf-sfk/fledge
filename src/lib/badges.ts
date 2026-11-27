import type { StartupBadges, StartupCard } from "./catalog";
import type { Session } from "./session";

type Client = Session["supabase"];

type BadgeRow = {
  startup_id: string;
  daily_wins: number | string | null;
  weekly_wins: number | string | null;
  last_daily_win: string | null;
  last_weekly_win: string | null;
};

// One query for the badge state of every startup a page is about to render.
// The view aggregates completed daily wins and historical weekly wins.
export async function loadStartupBadges(
  supabase: Client,
  startupIds: string[],
): Promise<Map<string, StartupBadges>> {
  const ids = [...new Set(startupIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const { data } = await supabase
    .from("startup_battle_badges")
    .select("startup_id, daily_wins, weekly_wins, last_daily_win, last_weekly_win")
    .in("startup_id", ids);

  return new Map(
    ((data ?? []) as BadgeRow[]).map((row) => [
      row.startup_id,
      {
        dailyWins: Number(row.daily_wins ?? 0),
        weeklyWins: Number(row.weekly_wins ?? 0),
        lastDailyWin: row.last_daily_win,
        lastWeeklyWin: row.last_weekly_win,
      },
    ]),
  );
}

export function attachStartupBadges(
  card: StartupCard,
  badges: Map<string, StartupBadges>,
): StartupCard {
  return { ...card, badges: badges.get(card.id) };
}
