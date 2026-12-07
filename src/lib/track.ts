import type { SupabaseClient } from "@supabase/supabase-js";
import { captureServer } from "@/lib/analytics/server";

// Internal event log (public.events). The admin /insights page reads these names, so they stay.
export type EventName =
  | "signup_completed"
  | "profile_completed"
  | "onboarding_step"
  | "card_viewed"
  | "card_action"
  | "message_sent";

// PostHog product events (see the "PostHog metrics" spec). Only successful actions are sent.
export type ProductEvent =
  | "registration_completed"
  | "profile_viewed"
  | "profile_saved"
  | "profile_interested"
  | "profile_rejected"
  | "match_created"
  | "chat_opened"
  | "message_sent";

type Person = { role: string | null; is_test: boolean | null; created_at: string | null };

async function person(supabase: SupabaseClient, userId: string): Promise<Person | null> {
  const { data } = await supabase.from("profiles").select("role, is_test, created_at").eq("id", userId).maybeSingle();
  return data;
}

// Fire-and-forget: write the internal log. A failed insert must never break the user action.
export async function track(
  supabase: SupabaseClient,
  userId: string,
  name: EventName,
  props: Record<string, unknown> = {},
) {
  const { error } = await supabase.from("events").insert({ user_id: userId, name, props });
  if (error) console.error("track failed", name, error.message);
}

// Send one product event to PostHog. Every event carries a stable user_id, the user's role and
// the test flag, and keeps the person properties (user_role, registration_date, is_test_user)
// current, so every insight can be split Founder vs Investor and test accounts filtered out.
export async function productEvent(
  supabase: SupabaseClient,
  userId: string,
  event: ProductEvent,
  props: Record<string, unknown> = {},
  known?: Person | null,
) {
  const p = known === undefined ? await person(supabase, userId) : known;
  const role = p?.role ?? null;
  // is_test is null when the caller cannot read that person's profile (the other side of a
  // match); the person property set by their own events still filters them.
  const test = p?.is_test == null ? {} : { is_test_user: Boolean(p.is_test) };
  await captureServer(userId, event, {
    user_id: userId,
    user_role: role,
    ...test,
    ...props,
    $set: { user_role: role, ...test },
    ...(p?.created_at ? { $set_once: { registration_date: p.created_at } } : {}),
  });
}

export async function loadPerson(supabase: SupabaseClient, userId: string) {
  return person(supabase, userId);
}
