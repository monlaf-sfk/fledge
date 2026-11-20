"use server";

import { revalidatePath } from "next/cache";
import { requireOnboarded } from "@/lib/session";
import { track } from "@/lib/track";
import { getDictionary } from "@/lib/i18n/server";

export async function sendMessage(matchId: string, body: string): Promise<{ error?: string }> {
  const { d } = await getDictionary();
  const text = body.trim();
  if (!text) return { error: d.matches.emptyMessage };
  if (text.length > 2000) return { error: d.matches.longMessage };

  const { supabase, userId } = await requireOnboarded();
  // RLS rejects the insert unless the user is a party of this match.
  const { error } = await supabase.from("messages").insert({ match_id: matchId, sender_id: userId, body: text });
  if (error) return { error: d.matches.sendFailed };

  await track(supabase, userId, "message_sent", { match_id: matchId, length: text.length });
  revalidatePath(`/matches/${matchId}`);
  return {};
}
