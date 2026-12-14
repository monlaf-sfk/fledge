"use server";

import { requireOnboarded } from "@/lib/session";
import { productEvent, track } from "@/lib/track";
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
  const { supabase, userId, role, ownCardId, isTest, createdAt } = await requireOnboarded();

  // The target kind, not the account role, decides which column receives the swipe.
  // This is what allows founder ↔ founder and investor ↔ investor cards in the feed.
  const column = targetKind === "investor" ? "investor_id" : "startup_id";

  // A repeated request with the same action is not a new user action: no analytics for it.
  const { data: before } = await supabase
    .from("swipes")
    .select("action")
    .eq("actor_id", userId)
    .eq(column, targetId)
    .maybeSingle();

  const { error } = await supabase.from("swipes").upsert(
    { actor_id: userId, [column]: targetId, action, updated_at: new Date().toISOString() },
    { onConflict: `actor_id,${column}` },
  );
  if (error) return { error: error.message };

  const repeated = before?.action === action;
  const me = { role, is_test: isTest, created_at: createdAt };
  const targetRole = targetKind === "investor" ? "investor" : "founder";
  const { data: target } = await supabase
    .from(targetKind === "investor" ? "investor_profiles" : "startups")
    .select("owner_id, is_demo")
    .eq("id", targetId)
    .maybeSingle();

  if (!repeated) {
    await track(supabase, userId, "card_action", {
      action,
      target_kind: targetKind,
      target_id: targetId,
      score: Math.max(0, Math.min(100, Math.round(score) || 0)),
    });
    await productEvent(
      supabase,
      userId,
      action === "pass" ? "profile_rejected" : action === "save" ? "profile_saved" : "profile_interested",
      {
        viewer_role: role,
        viewer_user_id: userId,
        target_role: targetRole,
        target_user_id: target?.owner_id ?? null,
        target_profile_id: targetId,
        is_demo_target: Boolean(target?.is_demo),
        direction: `${role}_to_${targetRole}`,
        fit_score: Math.max(0, Math.min(100, Math.round(score) || 0)),
      },
      me,
    );
  }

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

  // match_created only when this request turned a one-sided Interested into a mutual match:
  // the backend confirmed the match row, and the swipe was not already Interested before.
  // One event per participant, so match rates can be split Founder vs Investor.
  const fresh = match && Date.now() - new Date(match.created_at).getTime() < 15_000;
  if (match && fresh && !repeated && !match.is_demo) {
    const common = {
      match_id: match.id,
      match_type: match.kind,
      user_1_role: role,
      user_2_role: targetRole,
    };
    await productEvent(supabase, userId, "match_created", { ...common, is_initiator: true }, me);
    if (target?.owner_id) {
      await productEvent(
        supabase,
        target.owner_id,
        "match_created",
        { ...common, user_1_role: targetRole, user_2_role: role, is_initiator: false },
        { role: targetRole, is_test: null, created_at: null },
      );
    }
  }
  return { matchId: match?.id };
}

export async function trackCardView(
  targetId: string,
  score: number,
  position: number,
  targetKind: SwipeTargetKind,
) {
  const { supabase, userId, role, isTest, createdAt } = await requireOnboarded();
  const fit = Math.max(0, Math.min(100, Math.round(score) || 0));
  await track(supabase, userId, "card_viewed", {
    target_kind: targetKind,
    target_id: targetId,
    score: fit,
    position: Math.max(0, Math.round(position) || 0),
  });
  const targetRole = targetKind === "investor" ? "investor" : "founder";
  const { data: target } = await supabase
    .from(targetKind === "investor" ? "investor_profiles" : "startups")
    .select("owner_id, is_demo")
    .eq("id", targetId)
    .maybeSingle();
  await productEvent(
    supabase,
    userId,
    "profile_viewed",
    {
      viewer_role: role,
      viewer_user_id: userId,
      target_role: targetRole,
      target_user_id: target?.owner_id ?? null,
      target_profile_id: targetId,
      is_demo_target: Boolean(target?.is_demo),
      direction: `${role}_to_${targetRole}`,
      fit_score: fit,
      position: Math.max(0, Math.round(position) || 0),
    },
    { role, is_test: isTest, created_at: createdAt },
  );
}
