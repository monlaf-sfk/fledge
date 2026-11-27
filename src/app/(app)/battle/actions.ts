"use server";

import { revalidatePath } from "next/cache";
import type { BattleVoteResult, VoteCandidateResult } from "@/lib/battle-types";
import { getDictionary } from "@/lib/i18n/server";
import { requireOnboarded } from "@/lib/session";

type RpcPayload = {
  ok?: boolean;
  error?: string;
  voted_startup_id?: string;
  total_votes?: number;
  candidates?: { startup_id: string; vote_count: number; percentage: number }[];
};

export async function castBattleVote(
  battleId: string,
  startupId: string,
): Promise<BattleVoteResult> {
  const { supabase } = await requireOnboarded();
  const { d } = await getDictionary();

  const { data, error } = await supabase.rpc("cast_battle_vote", {
    p_battle_id: battleId,
    p_startup_id: startupId,
  });

  if (error) return { ok: false, error: d.battle.voteFailed };

  const payload = data as RpcPayload | null;
  if (!payload?.ok) {
    const code = payload?.error ?? "vote_rejected";
    const messages: Record<string, string> = {
      not_authenticated: d.battle.notAuthenticated,
      battle_not_found: d.battle.notFound,
      battle_closed: d.battle.battleClosed,
      not_a_candidate: d.battle.notACandidate,
      own_startup: d.battle.ownStartup,
      already_voted: d.battle.alreadyVoted,
      vote_rejected: d.battle.voteFailed,
    };
    return { ok: false, error: messages[code] ?? d.battle.voteFailed };
  }

  const candidates: VoteCandidateResult[] = (payload.candidates ?? []).map((candidate) => ({
    startup_id: candidate.startup_id,
    vote_count: Number(candidate.vote_count ?? 0),
    percentage: Number(candidate.percentage ?? 0),
  }));

  revalidatePath("/battle");
  return {
    ok: true,
    votedStartupId: payload.voted_startup_id ?? startupId,
    totalVotes: Number(payload.total_votes ?? 0),
    candidates,
  };
}
