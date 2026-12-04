import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Crown, Heart, Sparkles, Trophy } from "lucide-react";
import { BattleBadges } from "@/components/battle-badges";
import { StartupMark } from "@/components/startup-mark";
import { addDays, formatUtcDate, type DailyBattle, type WeeklyWinner } from "@/lib/battle-types";
import { loadBattlePage } from "@/lib/battle";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { getDictionary } from "@/lib/i18n/server";
import { industryLabel, stageLabel } from "@/lib/i18n/labels";
import { requireOnboarded } from "@/lib/session";
import { BattleClient } from "./battle-client";
import { Confetti } from "./confetti";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.battle.metadataTitle };
}

function SectionHeading({ eyebrow, title, note }: { eyebrow: string; title: string; note?: string }) {
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">{eyebrow}</p>
      <h2 className="mt-2 font-display text-[clamp(1.9rem,3.5vw,2.8rem)] leading-tight">{title}</h2>
      {note && <p className="mt-2 max-w-2xl text-sm text-ink-soft">{note}</p>}
    </div>
  );
}

function WeeklyWinnerBanner({
  winner,
  d,
  locale,
  justCrowned,
}: {
  winner: WeeklyWinner;
  d: Dictionary;
  locale: string;
  justCrowned: boolean;
}) {
  return (
    <section className="relative mt-10 overflow-hidden rounded-[30px] bg-gradient-to-br from-[#f6c453] via-[#ffe7a0] to-[#dfa62b] p-6 text-ink shadow-[0_30px_60px_-30px_rgba(246,196,83,0.65)] sm:p-8">
      {justCrowned && <Confetti />}
      <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-5">
          <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-ink text-[#f6c453] shadow-lg">
            <Crown className="size-8" strokeWidth={2} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink/70">
              <Sparkles className="mr-1 inline size-3 align-[-2px]" aria-hidden />
              {d.battle.weeklyWinner}
            </p>
            <p className="mt-1 font-display text-[clamp(2rem,4vw,3.2rem)] leading-none">
              {winner.startup_name}
            </p>
            <p className="mt-2 max-w-xl text-sm text-ink/75">{winner.startup_pitch}</p>
            <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/60">
              {d.battle.weekRange
                .replace("{start}", formatUtcDate(winner.week_start, locale))
                .replace("{end}", formatUtcDate(winner.week_end, locale))}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-6 sm:flex-col sm:items-end sm:gap-1">
          <p className="font-display text-4xl leading-none">{winner.daily_wins}</p>
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink/65">
            {d.battle.winsVotes
              .replace("{wins}", String(winner.daily_wins))
              .replace("{votes}", String(winner.total_votes))}
          </p>
        </div>
      </div>
    </section>
  );
}

function LatestResultBanner({
  result,
  d,
  locale,
  celebrate,
}: {
  result: DailyBattle;
  d: Dictionary;
  locale: string;
  celebrate: boolean;
}) {
  if (result.status === "tie") {
    return (
      <section className="mt-8 rounded-3xl border border-line bg-white/70 p-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-soft">
          {d.battle.latestResult} · {formatUtcDate(result.battle_date, locale)}
        </p>
        <p className="mt-2 font-display text-2xl">{d.battle.resultsTie}</p>
      </section>
    );
  }

  const winner = result.candidates.find((candidate) => candidate.startup.id === result.winner_startup_id);
  if (!winner) return null;

  return (
    <section className="relative mt-8 overflow-hidden rounded-3xl bg-ink p-6 text-paper">
      {celebrate && <Confetti pieces={22} />}
      <div className="relative flex flex-wrap items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <span className="grid size-12 place-items-center rounded-2xl bg-signal text-white">
            <Trophy className="size-6" strokeWidth={2.2} aria-hidden />
          </span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-paper/50">
              {d.battle.dailyWinner} · {formatUtcDate(result.battle_date, locale)}
            </p>
            <p className="mt-1 font-display text-3xl leading-none">{winner.startup.name}</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-full bg-paper/10 px-4 py-2 text-sm">
          <span className="font-medium text-signal">+1</span>
          <span className="text-paper/70">
            {d.battle.totalVotes.replace("{count}", String(result.total_votes))}
          </span>
        </div>
      </div>
    </section>
  );
}

function Leaderboard({
  standings,
  myStartupId,
  d,
  locale,
  weekStart,
}: {
  standings: Awaited<ReturnType<typeof loadBattlePage>>["standings"];
  myStartupId: string | null;
  d: Dictionary;
  locale: string;
  weekStart: string;
}) {
  if (standings.length === 0) {
    return (
      <div className="mt-6 rounded-3xl border-2 border-dashed border-ink/20 p-8 text-center text-sm text-ink-soft">
        {d.battle.leaderboardEmpty}
      </div>
    );
  }

  return (
    <div className="mt-6 overflow-hidden rounded-3xl border border-line bg-white/70">
      <div className="grid grid-cols-[2.2rem_1fr_4.5rem_4.5rem] gap-3 border-b border-line bg-paper px-4 py-3 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-soft sm:grid-cols-[3rem_1fr_6rem_6rem] sm:px-6">
        <span>{d.battle.currentPosition}</span>
        <span>{d.battle.startup}</span>
        <span className="text-right">{d.battle.dailyWins}</span>
        <span className="text-right">{d.battle.weeklyVotes}</span>
      </div>
      <ol className="divide-y divide-line">
        {standings.map((standing, index) => {
          const isMe = standing.startup.id === myStartupId;
          return (
            <li
              key={standing.startup.id}
              className={`grid grid-cols-[2.2rem_1fr_4.5rem_4.5rem] items-center gap-3 px-4 py-4 sm:grid-cols-[3rem_1fr_6rem_6rem] sm:px-6 ${
                isMe ? "bg-signal/5" : ""
              }`}
            >
              <span
                className={`font-display text-2xl leading-none ${
                  index === 0 ? "text-signal" : "text-ink-soft"
                }`}
              >
                {index + 1}
              </span>
              <div className="flex min-w-0 items-center gap-3">
                <StartupMark name={standing.startup.name} size={40} />
                <div className="min-w-0">
                  <p className="truncate font-medium">{standing.startup.name}</p>
                  <p className="truncate text-xs text-ink-soft">
                    {industryLabel(d, standing.startup.industry)} · {stageLabel(d, standing.startup.stage)} ·{" "}
                    <Heart className="inline size-3 align-[-2px] text-signal" aria-hidden /> {standing.total_likes}
                  </p>
                  {standing.startup.badges && (
                    <div className="mt-1">
                      <BattleBadges badges={standing.startup.badges} />
                    </div>
                  )}
                </div>
              </div>
              <div className="text-right">
                <p className="font-display text-2xl leading-none">{standing.daily_wins}</p>
                <p className="font-mono text-[9px] uppercase tracking-wider text-ink-soft">
                  {d.battle.winsShort}
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-2xl leading-none">{standing.total_votes}</p>
                <p className="font-mono text-[9px] uppercase tracking-wider text-ink-soft">
                  {d.battle.votesShort}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="border-t border-line px-4 py-3 text-xs text-ink-soft sm:px-6">
        {d.battle.weekOf.replace("{date}", formatUtcDate(weekStart, locale))} · {d.battle.tiebreakNote}
      </p>
    </div>
  );
}

function PreviousWinners({
  winners,
  d,
  locale,
}: {
  winners: WeeklyWinner[];
  d: Dictionary;
  locale: string;
}) {
  if (winners.length === 0) {
    return (
      <div className="mt-6 rounded-3xl border-2 border-dashed border-ink/20 p-8 text-center text-sm text-ink-soft">
        {d.battle.winnersEmpty}
      </div>
    );
  }

  return (
    <ol className="mt-6 space-y-3">
      {winners.map((winner) => (
        <li
          key={winner.week_start}
          className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-white/70 p-4"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#f6c453] text-ink">
            <Crown className="size-5" strokeWidth={2.2} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-xl leading-tight">{winner.startup_name}</p>
            <p className="text-xs text-ink-soft">
              {d.battle.weekRange
                .replace("{start}", formatUtcDate(winner.week_start, locale))
                .replace("{end}", formatUtcDate(winner.week_end, locale))}{" "}
              · {industryLabel(d, winner.startup_industry)}
              {winner.startup_stage ? ` · ${stageLabel(d, winner.startup_stage)}` : ""}
            </p>
          </div>
          <div className="text-right">
            <p className="font-display text-2xl leading-none">{winner.daily_wins}</p>
            <p className="font-mono text-[9px] uppercase tracking-wider text-ink-soft">
              {d.battle.winsVotes
                .replace("{wins}", String(winner.daily_wins))
                .replace("{votes}", String(winner.total_votes))}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default async function BattlePage() {
  const session = await requireOnboarded();
  const { d, locale } = await getDictionary();
  const data = await loadBattlePage(session);

  const latestWinner = data.winners[0] ?? null;
  const previousWeekStart = addDays(data.weekStart, -7);
  const justCrowned = latestWinner?.week_start === previousWeekStart;
  const previousResult =
    data.latestResult && data.latestResult.id !== data.battle?.id ? data.latestResult : null;
  const celebrateResult =
    previousResult?.battle_date === addDays(data.today, -1) || previousResult?.battle_date === data.today;

  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 pt-10">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">{d.battle.eyebrow}</p>
      <h1 className="mt-4 max-w-3xl font-display text-[clamp(2.4rem,5vw,4rem)] leading-[0.95] tracking-tight">
        {d.battle.titleA} <em className="italic text-signal">{d.battle.titleB}</em>
      </h1>
      <p className="mt-5 max-w-2xl text-ink-soft">{d.battle.intro}</p>

      {latestWinner && (
        <WeeklyWinnerBanner
          winner={latestWinner}
          d={d}
          locale={locale}
          justCrowned={Boolean(justCrowned)}
        />
      )}

      {previousResult && (
        <LatestResultBanner
          result={previousResult}
          d={d}
          locale={locale}
          celebrate={Boolean(celebrateResult)}
        />
      )}

      <section id="today" className="mt-14">
        <SectionHeading
          eyebrow={d.battle.eyebrow}
          title={d.battle.todayBattle}
          note={d.battle.todayNote}
        />
        {data.battle ? (
          <BattleClient
            battle={data.battle}
            myVoteStartupId={data.myVoteStartupId}
            myStartupId={data.myStartupId}
          />
        ) : (
          <div className="mt-6 rounded-[26px] border-2 border-dashed border-ink/20 p-10 text-center">
            <Trophy className="mx-auto size-10 text-signal" strokeWidth={1.6} aria-hidden />
            <p className="mt-4 font-display text-3xl">{d.battle.noBattleTitle}</p>
            <p className="mt-2 text-sm text-ink-soft">{d.battle.noBattleBody}</p>
            <Link
              href="/discover"
              className="mt-6 inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 font-medium text-paper transition hover:bg-signal"
            >
              {d.battle.noBattleCta}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        )}
      </section>

      <section id="leaderboard" className="mt-16">
        <SectionHeading
          eyebrow={d.battle.eyebrow}
          title={d.battle.leaderboard}
          note={d.battle.leaderboardNote}
        />
        <Leaderboard
          standings={data.standings}
          myStartupId={data.myStartupId}
          d={d}
          locale={locale}
          weekStart={data.weekStart}
        />
      </section>

      <section id="winners" className="mt-16">
        <SectionHeading
          eyebrow={d.battle.eyebrow}
          title={d.battle.previousWinners}
          note={d.battle.previousWinnersNote}
        />
        <PreviousWinners winners={data.winners} d={d} locale={locale} />
      </section>

      <section className="mt-12 rounded-3xl border border-signal/25 bg-signal/5 p-6">
        <p className="flex items-center gap-2 font-display text-2xl">
          <Heart className="size-5 text-signal" aria-hidden />
          {d.battle.oneVoteTitle}
        </p>
        <p className="mt-2 max-w-3xl text-sm text-ink-soft">{d.battle.oneVoteBody}</p>
      </section>
    </main>
  );
}
