import type { AccountSession } from "./session";
import type { Tracker } from "./events";

export type TargetKind = "startup" | "investor";
export type SwipeAction = "pass" | "save" | "interested";
export type Target = { kind: TargetKind; id: string };

export async function recordView(
  tracker: Tracker,
  target: Target,
  score: number,
  position: number,
): Promise<void> {
  await tracker.track("card_viewed", {
    target_kind: target.kind,
    target_id: target.id,
    score: Math.max(0, Math.min(100, Math.round(score))),
    position: Math.max(0, Math.round(position)),
  });
}

export async function swipeCard(
  account: AccountSession,
  tracker: Tracker,
  target: Target,
  action: SwipeAction,
  score: number,
): Promise<void> {
  const column = target.kind === "startup" ? "startup_id" : "investor_id";
  const { error } = await account.client.from("swipes").upsert(
    {
      actor_id: account.userId,
      [column]: target.id,
      action,
      updated_at: new Date().toISOString(),
    },
    { onConflict: `actor_id,${column}` },
  );
  if (error) throw new Error(`swipe failed for ${account.email}: ${error.message}`);

  await tracker.track("card_action", {
    action,
    target_kind: target.kind,
    target_id: target.id,
    score: Math.max(0, Math.min(100, Math.round(score))),
  });
}

// The trigger creates the match on the second Interested swipe, so both sessions
// can read it back and continue with messages.
export async function findMatch(
  account: AccountSession,
  startupId: string,
  investorId: string,
): Promise<string | null> {
  const { data } = await account.client
    .from("matches")
    .select("id")
    .eq("startup_id", startupId)
    .eq("investor_id", investorId)
    .maybeSingle();
  return data?.id ?? null;
}

export async function sendMessage(
  account: AccountSession,
  tracker: Tracker,
  matchId: string,
  body: string,
): Promise<void> {
  const text = body.slice(0, 2000);
  const { error } = await account.client
    .from("messages")
    .insert({ match_id: matchId, sender_id: account.userId, body: text });
  if (error)
    throw new Error(`message insert failed for ${account.email}: ${error.message}`);
  await tracker.track("message_sent", {
    match_id: matchId,
    length: text.length,
  });
}

export async function ensureBattle(account: AccountSession): Promise<string | null> {
  const { data, error } = await account.client.rpc("ensure_startup_battle");
  if (error) {
    console.error(`ensure_startup_battle failed: ${error.message}`);
    return null;
  }
  return typeof data === "string" ? data : null;
}

export async function castVote(
  account: AccountSession,
  battleId: string,
  startupId: string,
): Promise<boolean> {
  const { data, error } = await account.client.rpc("cast_battle_vote", {
    p_battle_id: battleId,
    p_startup_id: startupId,
  });
  if (error) {
    console.error(`cast_battle_vote failed: ${error.message}`);
    return false;
  }
  return Boolean(data && (data as { ok?: boolean }).ok);
}
