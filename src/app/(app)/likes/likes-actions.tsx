"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowRight, Heart, X } from "lucide-react";
import { swipe, type SwipeTargetKind } from "../discover/actions";
import { markMatchSeen } from "@/components/match-notifier";
import { useI18n } from "@/lib/i18n/client";

export function LikesActions({
  targetId,
  targetKind,
  score,
}: {
  targetId: string;
  targetKind: SwipeTargetKind;
  score: number;
}) {
  const { d } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [matchId, setMatchId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = (action: "pass" | "interested") =>
    startTransition(async () => {
      const res = await swipe(targetId, action, score, targetKind);
      if (res.error) return setError(res.error);
      if (res.matchId) {
        markMatchSeen(res.matchId);
        return setMatchId(res.matchId);
      }
      router.refresh();
    });

  if (matchId) {
    return (
      <Link href={`/matches/${matchId}`} className="flex items-center justify-center gap-2 rounded-2xl bg-signal px-5 py-3 text-center font-medium text-white">
        {d.likes.matched}
        <ArrowRight className="size-4" aria-hidden />
      </Link>
    );
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button
          disabled={pending}
          onClick={() => run("pass")}
          className="flex items-center justify-center gap-2 rounded-2xl border border-ink/15 bg-white px-4 py-3 font-medium transition hover:bg-paper-deep disabled:opacity-60"
        >
          <X className="size-4" aria-hidden /> {d.common.pass}
        </button>
        <button
          disabled={pending}
          onClick={() => run("interested")}
          className="flex items-center justify-center gap-2 rounded-2xl bg-signal px-4 py-3 font-medium text-white transition hover:bg-ink disabled:opacity-60"
        >
          <Heart className="size-4" aria-hidden /> {d.common.interested}
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-[#a8320a]">{error}</p>}
    </div>
  );
}
