import type { SupabaseClient } from "@supabase/supabase-js";
import { PostHog } from "posthog-node";
import type { Role } from "./session.js";

export type EventName =
  | "signup_completed"
  | "profile_completed"
  | "onboarding_step"
  | "card_viewed"
  | "card_action"
  | "message_sent"
  | "match_created";

export type Tracker = {
  // Writes to the events table and to PostHog, like the app's track().
  track(name: EventName, props?: Record<string, unknown>): Promise<void>;
  // PostHog only. Used for match_created, which the database trigger already writes
  // to events; inserting it again would duplicate the funnel row.
  capture(name: EventName, props?: Record<string, unknown>): Promise<void>;
};

export function createPosthog(key: string, host: string): PostHog | null {
  if (!key) return null;
  return new PostHog(key, { host, flushAt: 1, flushInterval: 0 });
}

// Writes the same event to the app's events table and to PostHog, mirroring
// src/lib/track.ts: the profile fields ride on every event as person properties.
function capturePosthog(
  posthog: PostHog | null,
  userId: string,
  role: Role,
  name: EventName,
  props: Record<string, unknown>,
): void {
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
}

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

      capturePosthog(posthog, userId, role, name, props);
    },
    async capture(name, props = {}) {
      capturePosthog(posthog, userId, role, name, props);
    },
  };
}
