"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, Heart, Lock, Trophy } from "lucide-react";
import { BattleBadges } from "@/components/battle-badges";
import { StartupMark } from "@/components/startup-mark";
import { formatUtcDate, type DailyBattle } from "@/lib/battle-types";
import { useI18n } from "@/lib/i18n/client";
import { industryLabel, stageLabel } from "@/lib/i18n/labels";
import { castBattleVote } from "./actions";

export function BattleClient({
  battle,
  myVoteStartupId,
  myStartupId,
}: {
  battle: DailyBattle;
  myVoteStartupId: string | null;
  myStartupId: string | null;
}) {
  const { d, locale } = useI18n();
  const router = useRouter();
  const [voted, setVoted] = useState<string | null>(myVoteStartupId);
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(battle.candidates.map((candidate) => [candidate.startup.id, candidate.vote_count])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const totalVotes = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const showResults = Boolean(voted) || battle.status !== "open";
  const maxVotes = Math.max(0, ...Object.values(counts));

  const percentage = (startupId: string) =>
    totalVotes > 0 ? Math.round(((counts[startupId] ?? 0) / totalVotes) * 100) : 0;

  const vote = (startupId: string) => {
    if (pending || voted || battle.status !== "open" || myStartupId === startupId) return;
    setError(null);
    setPendingId(startupId);
    startTransition(async () => {
      const result = await castBattleVote(battle.id, startupId);
      if (!result.ok) {
        setError(result.error);
        setPendingId(null);
        return;
      }
      setVoted(result.votedStartupId);
      setCounts(
        Object.fromEntries(result.candidates.map((candidate) => [candidate.startup_id, candidate.vote_count])),
      );
      setPendingId(null);
      router.refresh();
    });
  };

  const selectionNote = () => {
    if (battle.selection_basis === "week") return d.battle.likesWindowWeek;
    if (battle.selection_basis === "all_time") return d.battle.likesWindowAllTime;
    if (battle.selection_basis === "bootstrap") return d.battle.likesWindowBootstrap;
    return d.battle.likesWindowDaily.replace(
      "{date}",
      formatUtcDate(battle.likes_window_start.slice(0, 10), locale),
    );
  };

  const renderCandidate = (candidate: DailyBattle["candidates"][number]) => {
    const startup = candidate.startup;
    const isOwn = myStartupId === startup.id;
    const isVoted = voted === startup.id;
    const isWinner = battle.status === "completed" && battle.winner_startup_id === startup.id;
    const isLeading = showResults && totalVotes > 0 && (counts[startup.id] ?? 0) === maxVotes;
    const pct = percentage(startup.id);
    const disabled = pending || Boolean(voted) || battle.status !== "open" || isOwn;

    return (
      <article
        key={candidate.id}
        className={`relative flex min-h-full flex-col overflow-hidden rounded-[26px] border bg-white p-6 shadow-[0_30px_60px_-34px_rgba(20,38,31,0.45)] transition sm:p-7 ${
          isWinner || isLeading ? "border-signal ring-2 ring-signal/25" : "border-ink/15"
        }`}
      >
        {(isWinner || isLeading) && (
          <span className="absolute right-5 top-5 inline-flex items-center gap-1 rounded-full bg-signal px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-white">
            <Trophy className="size-3" strokeWidth={2.5} aria-hidden />
            {d.battle.firstPlace}
          </span>
        )}

        <div className="flex items-start gap-4">
          <StartupMark name={startup.name} size={64} />
          <div className="min-w-0">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-soft">
              {d.battle.candidate.replace("{n}", String(candidate.position))}
            </p>
            <h3 className="mt-1 font-display text-3xl leading-none">{startup.name}</h3>
            <p className="mt-2 text-sm leading-relaxed text-ink-soft">{startup.pitch}</p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-paper px-3 py-1 font-medium">{industryLabel(d, startup.industry)}</span>
          <span className="rounded-full bg-paper px-3 py-1 font-medium">{stageLabel(d, startup.stage)}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-signal/10 px-3 py-1 font-medium text-signal">
            <Heart className="size-3" strokeWidth={2.5} aria-hidden />
            {counts[startup.id] ?? candidate.vote_count} {d.battle.votesShort}
          </span>
        </div>
        {startup.badges && (
          <div className="mt-3">
            <BattleBadges badges={startup.badges} />
          </div>
        )}

        <div className="mt-auto pt-7">
          {showResults ? (
            <div className="space-y-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-display text-4xl leading-none">{pct}%</span>
                <span className="text-sm text-ink-soft">
                  {d.battle.totalVotes.replace("{count}", String(counts[startup.id] ?? 0))}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-paper-deep">
                <span
                  className="vote-bar block h-full rounded-full bg-signal"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-xs text-ink-soft">
              <Lock className="size-3.5 shrink-0" aria-hidden />
              {d.battle.resultsLocked}
            </p>
          )}

          <button
            type="button"
            onClick={() => vote(startup.id)}
            disabled={disabled}
            className={`mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3.5 font-medium transition ${
              disabled
                ? "cursor-not-allowed bg-paper-deep text-ink-soft"
                : "bg-signal text-white hover:bg-ink"
            }`}
          >
            {isOwn ? (
              <>
                <Lock className="size-4" aria-hidden /> {d.battle.ownStartup}
              </>
            ) : isVoted ? (
              <>
                <CheckCircle2 className="size-4" aria-hidden /> {d.battle.yourVote}
              </>
            ) : voted ? (
              <>
                <Lock className="size-4" aria-hidden /> {d.battle.voteLocked}
              </>
            ) : battle.status !== "open" ? (
              <>
                <Lock className="size-4" aria-hidden /> {d.battle.votingClosed}
              </>
            ) : pendingId === startup.id ? (
              d.battle.submittingVote
            ) : (
              <>
                <Heart className="size-4" aria-hidden /> {d.battle.voteFor}
              </>
            )}
          </button>
        </div>
      </article>
    );
  };

  const [first, second] = battle.candidates;

  return (
    <div className="mt-6">
      <p className="text-sm text-ink-soft">{selectionNote()}</p>

      {voted && (
        <p
          role="status"
          className="mt-5 flex items-center gap-2 rounded-2xl border border-moss/30 bg-moss/10 px-4 py-3 text-sm font-medium text-moss"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          {d.battle.voteSubmitted}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-5 rounded-2xl border border-signal/40 bg-signal/10 px-4 py-3 text-sm text-[#a8320a]">
          {error}
        </p>
      )}

      <div className="mt-6 grid gap-5 md:grid-cols-[1fr_auto_1fr] md:items-stretch">
        {first && renderCandidate(first)}
        {first && second && (
          <div className="flex items-center justify-center md:flex-col">
            <span
              aria-label={d.battle.ariaVs}
              className="vs-pulse grid size-14 place-items-center rounded-full bg-ink font-display text-xl italic text-paper shadow-xl"
            >
              VS
            </span>
          </div>
        )}
        {second && renderCandidate(second)}
      </div>

      <section className="mt-8 rounded-3xl border border-line bg-paper p-6 sm:p-7">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="font-display text-2xl">{d.battle.results}</h3>
          <span className="font-mono text-xs uppercase tracking-[0.14em] text-ink-soft">
            {d.battle.totalVotesLabel}: {totalVotes}
          </span>
        </div>

        {showResults ? (
          <div className="mt-5 space-y-4">
            {battle.candidates.map((candidate) => {
              const pct = percentage(candidate.startup.id);
              return (
                <div key={candidate.id}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium">{candidate.startup.name}</span>
                    <span className="text-ink-soft">
                      {counts[candidate.startup.id] ?? 0} · {pct}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-paper-deep">
                    <span
                      className={`vote-bar block h-full rounded-full ${
                        voted === candidate.startup.id ? "bg-signal" : "bg-moss"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {battle.status === "tie" && (
              <p className="rounded-xl border border-dashed border-ink/20 px-4 py-3 text-sm text-ink-soft">
                {d.battle.resultsTie}
              </p>
            )}
          </div>
        ) : (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
            <Lock className="size-4 shrink-0" aria-hidden />
            {d.battle.resultsLocked}
          </p>
        )}
      </section>
    </div>
  );
}
