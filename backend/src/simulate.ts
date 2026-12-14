import type { AccountSession } from "./session.js";
import type { Tracker } from "./events.js";

export type TargetKind = "startup" | "investor";
export type SwipeAction = "pass" | "save" | "interested";
export type Target = { kind: TargetKind; id: string };

// Card owner and role for the spec properties. Cards are public, so RLS lets any account
// read owner_id, exactly like the app's discover actions.
const owners = new Map<string, string | null>();
async function ownerOf(
  tracker: Tracker,
  target: Target,
): Promise<string | null> {
  if (owners.has(target.id)) return owners.get(target.id) ?? null;
  const table = target.kind === "startup" ? "startups" : "investor_profiles";
  const { data } = await tracker.client
    .from(table)
    .select("owner_id")
    .eq("id", target.id)
    .maybeSingle();
  const owner = (data?.owner_id as string | undefined) ?? null;
  owners.set(target.id, owner);
  return owner;
}

async function profileProps(tracker: Tracker, target: Target, score: number) {
  const targetRole = target.kind === "startup" ? "founder" : "investor";
  return {
    viewer_role: tracker.role,
    viewer_user_id: tracker.userId,
    target_role: targetRole,
    target_user_id: await ownerOf(tracker, target),
    target_profile_id: target.id,
    direction: `${tracker.role}_to_${targetRole}`,
    fit_score: Math.max(0, Math.min(100, Math.round(score))),
  };
}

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
  await tracker.product("profile_viewed", {
    ...(await profileProps(tracker, target, score)),
    position: Math.max(0, Math.round(position)),
  });
}

const SWIPE_EVENT = {
  pass: "profile_rejected",
  save: "profile_saved",
  interested: "profile_interested",
} as const;

export async function swipeCard(
  account: AccountSession,
  tracker: Tracker,
  target: Target,
  action: SwipeAction,
  score: number,
): Promise<void> {
  const column = target.kind === "startup" ? "startup_id" : "investor_id";
  // A repeated swipe with the same action is not a new user action: no analytics.
  const { data: before } = await account.client
    .from("swipes")
    .select("action")
    .eq("actor_id", account.userId)
    .eq(column, target.id)
    .maybeSingle();
  const { error } = await account.client.from("swipes").upsert(
    {
      actor_id: account.userId,
      [column]: target.id,
      action,
      updated_at: new Date().toISOString(),
    },
    { onConflict: `actor_id,${column}` },
  );
  if (error)
    throw new Error(`swipe failed for ${account.email}: ${error.message}`);

  if (before?.action === action) return;
  await tracker.track("card_action", {
    action,
    target_kind: target.kind,
    target_id: target.id,
    score: Math.max(0, Math.min(100, Math.round(score))),
  });
  await tracker.product(
    SWIPE_EVENT[action],
    await profileProps(tracker, target, score),
  );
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

// The database trigger already wrote match_created to events. Send the PostHog event
// for both participants, like the app, and only when this swipe created a fresh match.
// `initiator` is the session whose Interested swipe completed the match.
export async function mirrorMatch(
  initiator: Tracker,
  other: Tracker,
  match: MatchRef,
): Promise<void> {
  if (match.is_demo) return;
  if (Date.now() - new Date(match.created_at).getTime() >= 15_000) return;
  const common = { match_id: match.id, match_type: match.kind };
  await initiator.product("match_created", {
    ...common,
    user_1_role: initiator.role,
    user_2_role: other.role,
    is_initiator: true,
  });
  await other.product("match_created", {
    ...common,
    user_1_role: other.role,
    user_2_role: initiator.role,
    is_initiator: false,
  });
}

async function matchInfo(tracker: Tracker, matchId: string) {
  const { data } = await tracker.client
    .from("matches")
    .select("kind, is_demo")
    .eq("id", matchId)
    .maybeSingle();
  return data as { kind: string; is_demo: boolean } | null;
}

export async function sendMessage(
  account: AccountSession,
  tracker: Tracker,
  matchId: string,
  body: string,
): Promise<void> {
  const text = body.slice(0, 2000);
  // A user opens the chat before writing.
  const match = await matchInfo(tracker, matchId);
  await tracker.product("chat_opened", {
    match_id: matchId,
    match_type: match?.kind ?? null,
    is_demo_match: Boolean(match?.is_demo),
  });
  const { error } = await account.client
    .from("messages")
    .insert({ match_id: matchId, sender_id: account.userId, body: text });
  if (error)
    throw new Error(
      `message insert failed for ${account.email}: ${error.message}`,
    );
  await tracker.track("message_sent", {
    match_id: matchId,
    length: text.length,
  });

  const { data: senders } = await account.client
    .from("messages")
    .select("sender_id")
    .eq("match_id", matchId)
    .limit(2000);
  const all = senders ?? [];
  const mine = all.filter((m) => m.sender_id === account.userId).length;
  const others = all.length - mine;
  await tracker.product("message_sent", {
    match_id: matchId,
    match_type: match?.kind ?? null,
    is_demo_match: Boolean(match?.is_demo),
    sender_user_id: account.userId,
    sender_role: tracker.role,
    is_first_message_in_match: all.length === 1,
    is_first_message_by_sender: mine === 1,
    became_bilateral: mine === 1 && others > 0,
  });
}

export async function ensureBattle(
  account: AccountSession,
): Promise<string | null> {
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
