import type { SupabaseClient } from "@supabase/supabase-js";
import { PostHog } from "posthog-node";
import type { Role } from "./session";

export type EventName =
  | "signup_completed"
  | "profile_completed"
  | "onboarding_step"
  | "card_viewed"
  | "card_action"
  | "message_sent"
  | "match_created";

export type Tracker = {
  track(name: EventName, props?: Record<string, unknown>): Promise<void>;
};

export function createPosthog(key: string, host: string): PostHog | null {
  if (!key) return null;
  return new PostHog(key, { host, flushAt: 1, flushInterval: 0 });
}

// Writes the same event to the app's events table and to PostHog, mirroring
// src/lib/track.ts: the profile fields ride on every event as person properties.
export function createTracker(
  client: SupabaseClient,
  userId: string,
  role: Role,
  posthog: PostHog | null,
): Tracker {
  return {
    async track(name, props = {}) {
      const { error } = await client
        .from("events")
        .insert({ user_id: userId, name, props });
      if (error)
        console.error(`events insert failed (${name}): ${error.message}`);

      if (!posthog) return;
      try {
        posthog.capture({
          distinctId: userId,
          event: name,
          properties: { ...props, $set: { role, is_test: false } },
        });
      } catch (error) {
        console.error(`posthog capture failed (${name})`, error);
      }
    },
  };
}
