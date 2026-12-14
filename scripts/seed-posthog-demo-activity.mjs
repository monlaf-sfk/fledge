#!/usr/bin/env node

const API_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
const HOST = (process.env.POSTHOG_INGEST_HOST || "https://eu.i.posthog.com").replace(/\/+$/, "");

if (!API_KEY) {
  console.error("Missing NEXT_PUBLIC_POSTHOG_KEY.");
  process.exit(1);
}

const pairs = [
  { index: 1, daysAgo: 26 },
  { index: 2, daysAgo: 20 },
  { index: 3, daysAgo: 14 },
  { index: 4, daysAgo: 8 },
  { index: 5, daysAgo: 3 },
];
const events = [];
const now = new Date();

function at(daysAgo, daysAfterRegistration, minutesAfterRegistration) {
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - daysAgo + daysAfterRegistration,
      10,
      minutesAfterRegistration,
    ),
  ).toISOString();
}

function add(user, event, offset, properties = {}, daysAfterRegistration = 0) {
  const timestamp = at(user.daysAgo, daysAfterRegistration, offset);
  const insertId = properties.is_returning_action
    ? `${user.id}:${event}:return:${daysAfterRegistration}:${offset}`
    : `${user.id}:${event}:${offset}`;
  events.push({
    api_key: API_KEY,
    distinct_id: user.id,
    event,
    timestamp,
    properties: {
      $insert_id: insertId,
      user_id: user.id,
      user_role: user.role,
      is_test_user: false,
      is_synthetic_activity: true,
      $set: {
        user_role: user.role,
        is_test_user: false,
        is_synthetic_activity: true,
      },
      $set_once: { registration_date: at(user.daysAgo, 0, 0) },
      ...properties,
    },
  });
}

for (const pair of pairs) {
  const founder = {
    id: `fledge-synthetic-founder-${pair.index}`,
    role: "founder",
    daysAgo: pair.daysAgo,
  };
  const investor = {
    id: `fledge-synthetic-investor-${pair.index}`,
    role: "investor",
    daysAgo: pair.daysAgo,
  };
  const matchId = `fledge-synthetic-match-${pair.index}`;
  const matchType = "founder_investor";

  for (const [viewer, target] of [
    [founder, investor],
    [investor, founder],
  ]) {
    const shared = {
      viewer_role: viewer.role,
      viewer_user_id: viewer.id,
      target_role: target.role,
      target_user_id: target.id,
      target_profile_id: `synthetic-profile-${target.id}`,
      direction: `${viewer.role}_to_${target.role}`,
    };
    add(viewer, "registration_completed", 1, { user_role: viewer.role });
    add(viewer, "profile_viewed", 10, shared);
    add(viewer, "profile_saved", 15, shared);
    add(viewer, "profile_interested", 20, shared);
    add(viewer, "match_created", 24, {
      match_id: matchId,
      match_type: matchType,
      user_1_role: viewer.role,
      user_2_role: target.role,
      is_initiator: viewer.role === "founder",
    });
    add(viewer, "chat_opened", 26, {
      match_id: matchId,
      match_type: matchType,
    });
    add(viewer, "message_sent", 28, {
      match_id: matchId,
      match_type: matchType,
      sender_user_id: viewer.id,
      sender_role: viewer.role,
      is_first_message_by_sender: true,
      is_first_message_in_match: viewer.role === "founder",
      became_bilateral: viewer.role === "investor",
    });
    add(viewer, "profile_saved", 15, {
      ...shared,
      is_returning_action: true,
    }, 5);
  }
}

events.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

async function main() {
  let inserted = 0;
  for (const event of events) {
    const response = await fetch(`${HOST}/i/v0/e/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(event),
    });
    if (!response.ok) {
      throw new Error(
        `PostHog rejected ${event.event} for ${event.distinct_id} (${response.status}): ${await response.text()}`,
      );
    }
    inserted += 1;
  }
  console.log(
    `Submitted ${inserted} synthetic events for ${pairs.length} Founder-Investor pairs, distributed across the last 26 days. Events are marked is_synthetic_activity=true.`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
