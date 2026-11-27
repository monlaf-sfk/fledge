"use client";

import { Crown, Trophy } from "lucide-react";
import type { StartupBadges } from "@/lib/catalog";
import { useI18n } from "@/lib/i18n/client";

// Small, reusable marks shown on startup cards and battle rows. Gold is reserved
// for the weekly title; signal orange is the daily battle win.
export function BattleBadges({ badges }: { badges?: StartupBadges }) {
  const { d } = useI18n();
  if (!badges || (badges.dailyWins <= 0 && badges.weeklyWins <= 0)) return null;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {badges.weeklyWins > 0 && (
        <span
          title={d.battle.badgeWeeklyTitle}
          className="inline-flex items-center gap-1 rounded-full bg-[#f6c453] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-ink shadow-[0_0_14px_rgba(246,196,83,0.55)]"
        >
          <Crown className="size-3" strokeWidth={2.5} aria-hidden />
          {d.battle.badgeWeekly}
        </span>
      )}
      {badges.dailyWins > 0 && (
        <span
          title={d.battle.badgeDailyTitle}
          className="inline-flex items-center gap-1 rounded-full bg-signal px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-white"
        >
          <Trophy className="size-3" strokeWidth={2.5} aria-hidden />
          {d.battle.badgeDaily}
        </span>
      )}
    </span>
  );
}
