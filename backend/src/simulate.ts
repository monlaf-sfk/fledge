import type { AccountSession } from "./session.js";
import type { Tracker } from "./events.js";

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

export type MatchLookup =
  | { kind: "founder_investor"; startupId: string; investorId: string }
  | { kind: "founder_founder"; a: string; b: string }
  | { kind: "investor_investor"; a: string; b: string };

export type MatchRef = {
  id: string;
  kind: string;
  is_demo: boolean;
  created_at: string;
};

// The trigger creates the match on the second Interested swipe, so both sessions
// can read it back and continue with messages. Same-role pairs are stored in
// canonical id order by the trigger, so look them up that way.
export async function findMatch(
  account: AccountSession,
  lookup: MatchLookup,
): Promise<MatchRef | null> {
  let query = account.client
    .from("matches")
    .select("id, kind, is_demo, created_at");
  if (lookup.kind === "founder_investor") {
    query = query
      .eq("startup_id", lookup.startupId)
      .eq("investor_id", lookup.investorId);
  } else {
    const [a, b] = [lookup.a, lookup.b].sort();
    const prefix = lookup.kind === "founder_founder" ? "founder" : "investor";
    query = query.eq(`${prefix}_a_id`, a).eq(`${prefix}_b_id`, b);
  }
  const { data } = await query.maybeSingle();
  return (data as MatchRef | null) ?? null;
}

// The database trigger already wrote match_created to events. Only mirror the
// PostHog capture, and only when this swipe actually created a fresh match.
export async function mirrorMatch(
  tracker: Tracker,
  match: MatchRef,
): Promise<void> {
  if (Date.now() - new Date(match.created_at).getTime() >= 15_000) return;
  await tracker.capture("match_created", {
    match_id: match.id,
    is_demo: match.is_demo,
    kind: match.kind,
  });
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
