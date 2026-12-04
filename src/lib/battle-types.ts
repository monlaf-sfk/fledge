import type { StartupCard } from "./catalog";

export type BattleStatus = "open" | "completed" | "tie";
export type SelectionBasis = "daily" | "week" | "all_time" | "bootstrap";

export type BattleCandidate = {
  id: string;
  position: number;
  likes_count: number;
  vote_count: number;
  // All-time right swipes, loaded live; likes_count is the snapshot used for selection.
  total_likes: number;
  startup: StartupCard;
};

export type DailyBattle = {
  id: string;
  battle_date: string;
  likes_window_start: string;
  likes_window_end: string;
  selection_basis: SelectionBasis;
  status: BattleStatus;
  winner_startup_id: string | null;
  total_votes: number;
  completed_at: string | null;
  candidates: BattleCandidate[];
};

export type WeeklyStanding = {
  week_start: string;
  daily_wins: number;
  total_votes: number;
  battles_played: number;
  total_likes: number;
  startup: StartupCard;
};

export type WeeklyWinner = {
  week_start: string;
  week_end: string;
  startup_id: string | null;
  startup_name: string;
  startup_pitch: string;
  startup_industry: string;
  startup_stage: string | null;
  daily_wins: number;
  total_votes: number;
  created_at?: string;
};

export type PublicWeeklyWinner = Omit<WeeklyWinner, "created_at">;

export type VoteCandidateResult = {
  startup_id: string;
  vote_count: number;
  percentage: number;
};

export type BattleVoteResult =
  | {
      ok: true;
      votedStartupId: string;
      totalVotes: number;
      candidates: VoteCandidateResult[];
    }
  | { ok: false; error: string };

export function utcDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function utcWeekStart(dateStr = utcDate()): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  const day = d.getUTCDay(); // 0 = Sunday, 1 = Monday
  d.setUTCDate(d.getUTCDate() - ((day + 6) % 7));
  return d.toISOString().slice(0, 10);
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const LOCALES: Record<string, string> = { en: "en-GB", ru: "ru-RU", kk: "kk-KZ" };

// Dates in this feature are calendar dates in UTC; format them without letting
// the browser timezone move them a day.
export function formatUtcDate(
  dateStr: string,
  locale: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" },
): string {
  return new Intl.DateTimeFormat(LOCALES[locale] ?? "en-GB", {
    ...options,
    timeZone: "UTC",
  }).format(new Date(`${dateStr}T00:00:00.000Z`));
}
