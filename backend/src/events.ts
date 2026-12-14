import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PostHog } from "posthog-node";
import type { Role } from "./session.js";

// Internal event log (public.events), same names as the app's track().
export type EventName =
  | "signup_completed"
  | "profile_completed"
  | "onboarding_step"
  | "card_viewed"
  | "card_action"
  | "message_sent";

// PostHog product events, same names and properties as the app's productEvent()
// (src/lib/track.ts, "PostHog metrics" spec).
export type ProductEvent =
  | "registration_completed"
  | "profile_viewed"
  | "profile_saved"
  | "profile_interested"
  | "profile_rejected"
  | "match_created"
  | "chat_opened"
  | "message_sent";

// Managed sessions act directly on Supabase without opening the app UI, so PostHog
// never sees a browser pageview. Web analytics aggregates sessions, not raw events, and
// a session only exists for events carrying a valid UUIDv7 `$session_id`
// (posthog.com/docs/data/sessions). The web SDK creates that id in the browser, so
// backend jobs mint one per session and send the pageview with it.
const APP_URL = "https://fledge-theta.vercel.app";

// UUIDv7: 48-bit big-endian millisecond timestamp, then random. PostHog requires the
// timestamp part to be at or before the first event of the session.
function sessionId(now = Date.now()): string {
  const bytes = randomBytes(16);
  let rest = BigInt(now);
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

export type Tracker = {
  userId: string;
  role: Role;
  client: SupabaseClient;
  // Writes the internal events table only, like the app's track().
  track(name: EventName, props?: Record<string, unknown>): Promise<void>;
  // Sends one product event to PostHog for this account, like the app's productEvent().
  product(event: ProductEvent, props?: Record<string, unknown>): Promise<void>;
  // Backend pageview, so web analytics counts this session as an active user.
  pageview(path?: string): Promise<void>;
};

export function createPosthog(key: string, host: string): PostHog | null {
  if (!key) return null;
  return new PostHog(key, { host, flushAt: 1, flushInterval: 0 });
}

async function capture(
  posthog: PostHog | null,
  userId: string,
  role: Role,
  event: ProductEvent | "$pageview",
  props: Record<string, unknown>,
  registeredAt: string | null,
): Promise<void> {
  if (!posthog) return;
  try {
    posthog.capture({
      distinctId: userId,
      event,
      properties: {
        user_id: userId,
        user_role: role,
        is_test_user: false,
        is_synthetic_activity: true,
        ...props,
        $set: {
          user_role: role,
          is_test_user: false,
          is_synthetic_activity: true,
        },
        ...(registeredAt
          ? { $set_once: { registration_date: registeredAt } }
          : {}),
      },
    });
    // Flush each event before the next one, like the app's captureServer(). Parallel
    // background flushes with flushAt: 1 drop events.
    await posthog.flush();
  } catch (error) {
    console.error(`posthog capture failed (${event})`, error);
  }
}

export function createTracker(
  client: SupabaseClient,
  userId: string,
  role: Role,
  posthog: PostHog | null,
): Tracker {
  // registration_date comes from the profile row, as in the app. Loaded once per session.
  let registeredAt: Promise<string | null> | null = null;
  const registration = () => {
    registeredAt ??= Promise.resolve(
      client
        .from("profiles")
        .select("created_at")
        .eq("id", userId)
        .maybeSingle(),
    ).then(({ data }) => (data?.created_at as string | undefined) ?? null);
    return registeredAt;
  };

  return {
    userId,
    role,
    client,
    async track(name, props = {}) {
      const { error } = await client
        .from("events")
        .insert({ user_id: userId, name, props });
      if (error)
        console.error(`events insert failed (${name}): ${error.message}`);
    },
    async product(event, props = {}) {
      await capture(posthog, userId, role, event, props, await registration());
    },
    async pageview(path = "/discover") {
      const url = new URL(path, APP_URL);
      const session = sessionId();
      await capture(
        posthog,
        userId,
        role,
        "$pageview",
        {
          $current_url: url.toString(),
          $host: url.host,
          $pathname: url.pathname,
          $referrer: "$direct",
          $session_id: session,
        },
        await registration(),
      );
    },
  };
}
