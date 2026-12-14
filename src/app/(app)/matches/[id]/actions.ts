"use server";

import { revalidatePath } from "next/cache";
import { requireOnboarded } from "@/lib/session";
import { productEvent, track } from "@/lib/track";
import { getDictionary } from "@/lib/i18n/server";

async function matchType(supabase: Awaited<ReturnType<typeof requireOnboarded>>["supabase"], matchId: string) {
  // RLS returns the row only to a participant of the match.
  const { data } = await supabase.from("matches").select("kind, is_demo").eq("id", matchId).maybeSingle();
  return data;
}

export async function sendMessage(matchId: string, body: string): Promise<{ error?: string }> {
  const { d } = await getDictionary();
  const text = body.trim();
  if (!text) return { error: d.matches.emptyMessage };
  if (text.length > 2000) return { error: d.matches.longMessage };

  const { supabase, userId, role, isTest, createdAt } = await requireOnboarded();
  // RLS rejects the insert unless the user is a party of this match.
  const { error } = await supabase.from("messages").insert({ match_id: matchId, sender_id: userId, body: text });
  if (error) return { error: d.matches.sendFailed };

  await track(supabase, userId, "message_sent", { match_id: matchId, length: text.length });

  // Conversation flags for the spec metrics: a match counts as a conversation after its first
  // real message, and as a bilateral conversation once both sides have written.
  const [{ data: senders }, match] = await Promise.all([
    supabase.from("messages").select("sender_id").eq("match_id", matchId).limit(2000),
    matchType(supabase, matchId),
  ]);
  const all = senders ?? [];
  const mine = all.filter((m) => m.sender_id === userId).length;
  const others = all.length - mine;
  await productEvent(
    supabase,
    userId,
    "message_sent",
    {
      match_id: matchId,
      match_type: match?.kind ?? null,
      is_demo_match: Boolean(match?.is_demo),
      sender_user_id: userId,
      sender_role: role,
      is_first_message_in_match: all.length === 1,
      is_first_message_by_sender: mine === 1,
      // true exactly once per match: the message that makes the chat two-sided
      became_bilateral: mine === 1 && others > 0,
    },
    { role, is_test: isTest, created_at: createdAt },
  );
  revalidatePath(`/matches/${matchId}`);
  return {};
}

// Fired once per chat page mount from the client, so message re-renders do not repeat it.
export async function trackChatOpened(matchId: string) {
  const { supabase, userId, role, isTest, createdAt } = await requireOnboarded();
  const match = await matchType(supabase, matchId);
  if (!match) return;
  await productEvent(
    supabase,
    userId,
    "chat_opened",
    { match_id: matchId, match_type: match.kind, is_demo_match: Boolean(match.is_demo) },
    { role, is_test: isTest, created_at: createdAt },
  );
}
