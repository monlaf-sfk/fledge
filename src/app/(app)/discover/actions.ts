"use server";

import { requireOnboarded } from "@/lib/session";
import { track } from "@/lib/track";
import { captureServer } from "@/lib/analytics/server";
import { getDictionary } from "@/lib/i18n/server";

export type SwipeAction = "pass" | "save" | "interested";
export type SwipeTargetKind = "startup" | "investor";
export type SwipeResult = { matchId?: string; error?: string };

const ACTIONS: SwipeAction[] = ["pass", "save", "interested"];
const TARGET_KINDS: SwipeTargetKind[] = ["startup", "investor"];

export async function swipe(
  targetId: string,
  action: SwipeAction,
  score: number,
  targetKind: SwipeTargetKind,
): Promise<SwipeResult> {
  const { d } = await getDictionary();
  if (!ACTIONS.includes(action)) return { error: d.discover.unknownAction };
  if (!TARGET_KINDS.includes(targetKind)) return { error: d.discover.unknownAction };
  const { supabase, userId, role, ownCardId } = await requireOnboarded();

  // The target kind, not the account role, decides which column receives the swipe.
  // This is what allows founder ↔ founder and investor ↔ investor cards in the feed.
  const column = targetKind === "investor" ? "investor_id" : "startup_id";
  const { error } = await supabase.from("swipes").upsert(
    { actor_id: userId, [column]: targetId, action, updated_at: new Date().toISOString() },
    { onConflict: `actor_id,${column}` },
  );
  if (error) return { error: error.message };

  await track(supabase, userId, "card_action", {
    action,
    target_kind: targetKind,
    target_id: targetId,
    score: Math.max(0, Math.min(100, Math.round(score) || 0)),
  });

  // No revalidatePath here: it would re-render the feed under the open deck and skip cards.
  // App pages are dynamic, so Saved and Matches load fresh data on navigation anyway.
  if (action !== "interested") return {};

  // The trigger creates the match in the same statement when interest is mutual.
  let query = supabase.from("matches").select("id, is_demo, created_at, kind");
  if (targetKind === "investor" && role === "founder") {
    query = query.eq("startup_id", ownCardId!).eq("investor_id", targetId);
  } else if (targetKind === "startup" && role === "investor") {
    query = query.eq("startup_id", targetId).eq("investor_id", ownCardId!);
  } else if (targetKind === "startup" && role === "founder") {
    const [a, b] = [ownCardId!, targetId].sort();
    query = query.eq("founder_a_id", a).eq("founder_b_id", b);
  } else {
    const [a, b] = [ownCardId!, targetId].sort();
    query = query.eq("investor_a_id", a).eq("investor_b_id", b);
  }
  const { data: match } = await query.maybeSingle();

  // The DB trigger logs match_created in our events table; mirror new matches to PostHog.
  if (match && Date.now() - new Date(match.created_at).getTime() < 15_000) {
    await captureServer(userId, "match_created", {
      match_id: match.id,
      is_demo: match.is_demo,
      kind: match.kind,
      role,
      $set: { role },
    });
  }
  return { matchId: match?.id };
}

export async function trackCardView(
  targetId: string,
  score: number,
  position: number,
  targetKind: SwipeTargetKind,
) {
  const { supabase, userId } = await requireOnboarded();
  await track(supabase, userId, "card_viewed", {
    target_kind: targetKind,
    target_id: targetId,
    score: Math.max(0, Math.min(100, Math.round(score) || 0)),
    position: Math.max(0, Math.round(position) || 0),
  });
}
