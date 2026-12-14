#!/usr/bin/env node
/**
 * Provision the Fledge Minimum Product Analytics Dashboard & Core Funnel in PostHog.
 *
 * Usage:
 *   POSTHOG_PERSONAL_API_KEY=phx_... node scripts/setup-posthog-dashboard.mjs
 *
 * Optional env vars:
 *   POSTHOG_HOST=https://eu.posthog.com
 *   POSTHOG_PROJECT_ID=12345
 */

const HOST = (process.env.POSTHOG_HOST || "https://eu.posthog.com").replace(/\/+$/, "");
const API_KEY = process.env.POSTHOG_PERSONAL_API_KEY?.trim();

if (!API_KEY) {
  console.error(
    "Missing POSTHOG_PERSONAL_API_KEY (phx_...). Create one in PostHog -> Settings -> Personal API Keys.",
  );
  process.exit(1);
}

async function api(path, options = {}) {
  const res = await fetch(`${HOST}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  if (!res.ok) {
    throw new Error(`PostHog API ${options.method || "GET"} ${path} failed (${res.status}): ${text}`);
  }
  return json;
}

async function resolveProjectId() {
  if (process.env.POSTHOG_PROJECT_ID) return Number(process.env.POSTHOG_PROJECT_ID);
  const data = await api("/api/projects/");
  const results = data?.results || [];
  if (results.length === 0) throw new Error("No PostHog projects accessible with this key.");
  if (results.length === 1) return results[0].id;
  const fledge = results.find((p) => /fledge/i.test(p.name));
  if (fledge) return fledge.id;
  throw new Error(
    `Multiple PostHog projects found (${results.map((p) => `${p.id}:${p.name}`).join(", ")}). Set POSTHOG_PROJECT_ID.`,
  );
}

const NOT_TEST_PERSON = {
  type: "person",
  key: "is_test_user",
  value: [true],
  operator: "is_not",
};

const REAL_USER_HOGQL = "coalesce(toString(person.properties.is_test_user), 'false') != 'true'";

async function ensureAction(projectId, name, steps) {
  const existing = await api(`/api/projects/${projectId}/actions/?limit=100`);
  const found = (existing?.results || []).find((a) => a.name === name && !a.deleted);
  if (found) {
    return await api(`/api/projects/${projectId}/actions/${found.id}/`, {
      method: "PATCH",
      body: JSON.stringify({ name, steps }),
    });
  }
  return await api(`/api/projects/${projectId}/actions/`, {
    method: "POST",
    body: JSON.stringify({ name, steps }),
  });
}

async function ensureDashboard(projectId, name, description) {
  const existing = await api(`/api/projects/${projectId}/dashboards/?limit=100`);
  const found = (existing?.results || []).find((d) => d.name === name && !d.deleted);
  if (found) return found;
  return await api(`/api/projects/${projectId}/dashboards/`, {
    method: "POST",
    body: JSON.stringify({ name, description, pinned: true }),
  });
}

async function upsertInsight(projectId, dashboardId, existingInsights, spec) {
  const found = existingInsights.find((i) => i.name === spec.name && !i.deleted);
  const payload = {
    name: spec.name,
    description: spec.description,
    dashboards: [dashboardId],
    query: spec.query,
  };
  if (found) {
    return await api(`/api/projects/${projectId}/insights/${found.id}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  }
  return await api(`/api/projects/${projectId}/insights/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

function hogqlTable(name, description, query) {
  return {
    name,
    description,
    query: {
      kind: "DataVisualizationNode",
      source: {
        kind: "HogQLQuery",
        query: query.trim(),
      },
    },
  };
}

async function main() {
  const projectId = await resolveProjectId();
  console.log(`Connected to PostHog project ${projectId} (${HOST})`);

  // Actions allow multi-event steps in PostHog Trends & Funnels.
  const discoveryAction = await ensureAction(
    projectId,
    "Fledge: Discovery Action (Save / Interested / Reject)",
    [
      { event: "profile_saved" },
      { event: "profile_interested" },
      { event: "profile_rejected" },
    ],
  );
  const meaningfulAction = await ensureAction(
    projectId,
    "Fledge: Meaningful Product Action",
    [
      { event: "profile_saved" },
      { event: "profile_interested" },
      { event: "profile_rejected" },
      { event: "match_created" },
      { event: "message_sent" },
    ],
  );

  const dashboard = await ensureDashboard(
    projectId,
    "Fledge — Product Analytics",
    "Minimum viable marketplace analytics: Founder vs Investor registration, activation, active users, interested rate, mutual matches, time to match, retention, bilateral conversations, and core funnel.",
  );
  console.log(`Dashboard ready: ${HOST}/project/${projectId}/dashboard/${dashboard.id}`);

  const insightsResp = await api(`/api/projects/${projectId}/insights/?limit=200`);
  const existingInsights = insightsResp?.results || [];

  const specs = [
    // 1. Completed Registrations — Founder vs Investor
    {
      name: "1. Completed Registrations — Founder vs Investor",
      description: "Unique users completing registration (onboarding), split by user_role.",
      query: {
        kind: "InsightVizNode",
        source: {
          kind: "TrendsQuery",
          series: [
            {
              kind: "EventsNode",
              event: "registration_completed",
              name: "Completed Registrations",
              math: "dau",
            },
          ],
          interval: "week",
          dateRange: { date_from: "-30d" },
          properties: [NOT_TEST_PERSON],
          breakdownFilter: {
            breakdown: "user_role",
            breakdown_type: "event",
          },
        },
      },
    },

    // 2. Activation Rate — Founder vs Investor
    hogqlTable(
      "2. Activation Rate — Founder vs Investor",
      "Percentage of newly registered users who perform >= 1 discovery action (Save / Interested / Reject) within 7 days of registration.",
      `
      WITH regs AS (
        SELECT
          distinct_id,
          coalesce(nullIf(toString(properties.user_role), ''), toString(person.properties.user_role), 'unknown') AS role,
          min(timestamp) AS reg_at
        FROM events
        WHERE event = 'registration_completed'
          AND ${REAL_USER_HOGQL}
        GROUP BY distinct_id, role
      ),
      disc AS (
        SELECT
          distinct_id,
          min(timestamp) AS first_action_at
        FROM events
        WHERE event IN ('profile_saved', 'profile_interested', 'profile_rejected')
          AND ${REAL_USER_HOGQL}
        GROUP BY distinct_id
      )
      SELECT
        r.role AS user_role,
        count() AS registered_users,
        countIf(d.first_action_at IS NOT NULL AND d.first_action_at <= r.reg_at + INTERVAL 7 DAY) AS activated_users,
        round(countIf(d.first_action_at IS NOT NULL AND d.first_action_at <= r.reg_at + INTERVAL 7 DAY) * 100.0 / nullIf(count(), 0), 1) AS activation_rate_pct
      FROM regs r
      LEFT JOIN disc d ON d.distinct_id = r.distinct_id
      GROUP BY r.role
      ORDER BY r.role
      `,
    ),

    // 3. Weekly Active Founders vs Weekly Active Investors
    {
      name: "3. Weekly Active Founders vs Weekly Active Investors",
      description: "Unique Founders and Investors performing >= 1 meaningful action (Save, Interested, Reject, Match, Message) per week.",
      query: {
        kind: "InsightVizNode",
        source: {
          kind: "TrendsQuery",
          series: [
            {
              kind: "ActionsNode",
              id: meaningfulAction.id,
              name: "Meaningful Product Action",
              math: "dau",
            },
          ],
          interval: "week",
          dateRange: { date_from: "-90d" },
          properties: [NOT_TEST_PERSON],
          breakdownFilter: {
            breakdown: "user_role",
            breakdown_type: "person",
          },
        },
      },
    },

    // 3b. Monthly Active Founders vs Monthly Active Investors
    {
      name: "3b. Monthly Active Founders vs Monthly Active Investors",
      description: "Unique Founders and Investors performing >= 1 meaningful action (Save, Interested, Reject, Match, Message) per month.",
      query: {
        kind: "InsightVizNode",
        source: {
          kind: "TrendsQuery",
          series: [
            {
              kind: "ActionsNode",
              id: meaningfulAction.id,
              name: "Meaningful Product Action",
              math: "dau",
            },
          ],
          interval: "month",
          dateRange: { date_from: "-180d" },
          properties: [NOT_TEST_PERSON],
          breakdownFilter: {
            breakdown: "user_role",
            breakdown_type: "person",
          },
        },
      },
    },

    // 4. Interested Rate
    hogqlTable(
      "4. Interested Rate (by viewer -> target role)",
      "Percentage of viewed profiles that receive an Interested action, segmented by direction.",
      `
      SELECT
        coalesce(toString(properties.viewer_role), 'unknown') AS viewer_role,
        coalesce(toString(properties.target_role), 'unknown') AS target_role,
        countIf(event = 'profile_viewed') AS profiles_viewed,
        countIf(event = 'profile_interested') AS interested_actions,
        round(countIf(event = 'profile_interested') * 100.0 / nullIf(countIf(event = 'profile_viewed'), 0), 1) AS interested_rate_pct
      FROM events
      WHERE event IN ('profile_viewed', 'profile_interested')
        AND ${REAL_USER_HOGQL}
      GROUP BY viewer_role, target_role
      ORDER BY viewer_role, target_role
      `,
    ),

    // 5. Mutual Match Rate — Founder vs Investor
    hogqlTable(
      "5. Mutual Match Rate — Founder vs Investor",
      "Percentage of active users (meaningful action) who receive >= 1 mutual match.",
      `
      WITH active_users AS (
        SELECT DISTINCT
          distinct_id,
          coalesce(nullIf(toString(person.properties.user_role), ''), toString(properties.user_role), 'unknown') AS role
        FROM events
        WHERE event IN ('profile_saved', 'profile_interested', 'profile_rejected', 'match_created', 'message_sent')
          AND ${REAL_USER_HOGQL}
      ),
      matched_users AS (
        SELECT DISTINCT distinct_id
        FROM events
        WHERE event = 'match_created'
          AND ${REAL_USER_HOGQL}
      )
      SELECT
        a.role AS user_role,
        count() AS active_users,
        countIf(m.distinct_id IS NOT NULL) AS users_with_match,
        round(countIf(m.distinct_id IS NOT NULL) * 100.0 / nullIf(count(), 0), 1) AS mutual_match_rate_pct
      FROM active_users a
      LEFT JOIN matched_users m ON m.distinct_id = a.distinct_id
      GROUP BY a.role
      ORDER BY a.role
      `,
    ),

    // 6. Match-to-Conversation Rate
    hogqlTable(
      "6. Match-to-Conversation Rate",
      "Percentage of mutual matches that receive >= 1 message, and stricter bilateral rate where both participants send >= 1 message.",
      `
      WITH matches AS (
        SELECT DISTINCT
          toString(properties.match_id) AS match_id,
          coalesce(toString(properties.match_type), 'unknown') AS match_type
        FROM events
        WHERE event = 'match_created'
          AND properties.match_id IS NOT NULL
          AND ${REAL_USER_HOGQL}
      ),
      msgs AS (
        SELECT
          toString(properties.match_id) AS match_id,
          count() AS message_count,
          uniqExact(coalesce(nullIf(toString(properties.sender_user_id), ''), distinct_id)) AS unique_senders
        FROM events
        WHERE event = 'message_sent'
          AND coalesce(toString(properties.is_demo_match), 'false') != 'true'
          AND properties.match_id IS NOT NULL
          AND ${REAL_USER_HOGQL}
        GROUP BY match_id
      )
      SELECT
        m.match_type AS match_type,
        count() AS total_matches,
        countIf(coalesce(g.message_count, 0) >= 1) AS matches_with_message,
        round(countIf(coalesce(g.message_count, 0) >= 1) * 100.0 / nullIf(count(), 0), 1) AS match_to_conversation_pct,
        countIf(coalesce(g.unique_senders, 0) >= 2) AS bilateral_matches,
        round(countIf(coalesce(g.unique_senders, 0) >= 2) * 100.0 / nullIf(count(), 0), 1) AS bilateral_match_to_conv_pct
      FROM matches m
      LEFT JOIN msgs g ON g.match_id = m.match_id
      GROUP BY m.match_type
      ORDER BY m.match_type
      `,
    ),

    // 7. Median Time to First Match
    hogqlTable(
      "7. Median Time to First Match",
      "Median hours between registration_completed and each user's first match_created.",
      `
      WITH regs AS (
        SELECT
          distinct_id,
          coalesce(nullIf(toString(properties.user_role), ''), toString(person.properties.user_role), 'unknown') AS role,
          min(timestamp) AS reg_at
        FROM events
        WHERE event = 'registration_completed'
          AND ${REAL_USER_HOGQL}
        GROUP BY distinct_id, role
      ),
      first_match AS (
        SELECT
          distinct_id,
          min(timestamp) AS first_match_at
        FROM events
        WHERE event = 'match_created'
          AND ${REAL_USER_HOGQL}
        GROUP BY distinct_id
      )
      SELECT
        r.role AS user_role,
        count() AS matched_users,
        round(quantile(0.5)(dateDiff('minute', r.reg_at, f.first_match_at)) / 60.0, 2) AS median_hours_to_first_match,
        round(avg(dateDiff('minute', r.reg_at, f.first_match_at)) / 60.0, 2) AS avg_hours_to_first_match
      FROM regs r
      INNER JOIN first_match f ON f.distinct_id = r.distinct_id
      WHERE f.first_match_at >= r.reg_at
      GROUP BY r.role
      ORDER BY r.role
      `,
    ),

    // 8. 30-Day Retention — Founder vs Investor
    hogqlTable(
      "8. 30-Day Retention — Founder vs Investor",
      "Activated users who return on a later day (within 30 days of activation) and perform >= 1 meaningful action.",
      `
      WITH activated AS (
        SELECT
          distinct_id,
          coalesce(nullIf(toString(person.properties.user_role), ''), toString(properties.user_role), 'unknown') AS role,
          toDate(min(timestamp)) AS first_day
        FROM events
        WHERE event IN ('profile_saved', 'profile_interested', 'profile_rejected')
          AND ${REAL_USER_HOGQL}
        GROUP BY distinct_id, role
      ),
      meaningful_days AS (
        SELECT DISTINCT
          distinct_id,
          toDate(timestamp) AS action_day
        FROM events
        WHERE event IN ('profile_saved', 'profile_interested', 'profile_rejected', 'match_created', 'message_sent')
          AND ${REAL_USER_HOGQL}
      )
      SELECT
        a.role AS user_role,
        count(DISTINCT a.distinct_id) AS activated_users,
        count(DISTINCT if(m.action_day > a.first_day AND m.action_day <= a.first_day + 30, a.distinct_id, NULL)) AS retained_30d_users,
        round(
          count(DISTINCT if(m.action_day > a.first_day AND m.action_day <= a.first_day + 30, a.distinct_id, NULL)) * 100.0
          / nullIf(count(DISTINCT a.distinct_id), 0),
          1
        ) AS retention_30d_pct
      FROM activated a
      LEFT JOIN meaningful_days m ON m.distinct_id = a.distinct_id
      GROUP BY a.role
      ORDER BY a.role
      `,
    ),

    // 9. Active Bilateral Conversations
    hogqlTable(
      "9. Active Bilateral Conversations",
      "Matched chats where both participants have sent at least one message.",
      `
      SELECT
        coalesce(toString(properties.match_type), 'unknown') AS match_type,
        countDistinct(toString(properties.match_id)) AS active_bilateral_conversations
      FROM events
      WHERE event = 'message_sent'
        AND toString(properties.became_bilateral) = 'true'
        AND coalesce(toString(properties.is_demo_match), 'false') != 'true'
        AND ${REAL_USER_HOGQL}
      GROUP BY match_type
      ORDER BY match_type
      `,
    ),

    // 10. Core Funnel
    {
      name: "10. Core Funnel: Registration -> Discovery -> Interested -> Match -> Conversation",
      description: "End-to-end Fledge marketplace funnel split by Founder vs Investor.",
      query: {
        kind: "InsightVizNode",
        source: {
          kind: "FunnelsQuery",
          series: [
            {
              kind: "EventsNode",
              event: "registration_completed",
              name: "1. Registration Completed",
            },
            {
              kind: "ActionsNode",
              id: discoveryAction.id,
              name: "2. First Discovery Action",
            },
            {
              kind: "EventsNode",
              event: "profile_interested",
              name: "3. Interested",
            },
            {
              kind: "EventsNode",
              event: "match_created",
              name: "4. Mutual Match",
            },
            {
              kind: "EventsNode",
              event: "message_sent",
              name: "5. First Message",
              properties: [{ type: "event", key: "is_demo_match", value: [true], operator: "is_not" }],
            },
            {
              kind: "EventsNode",
              event: "message_sent",
              name: "6. Bilateral Conversation",
              properties: [
                { type: "event", key: "became_bilateral", value: [true], operator: "exact" },
                { type: "event", key: "is_demo_match", value: [true], operator: "is_not" },
              ],
            },
          ],
          dateRange: { date_from: "-90d" },
          properties: [NOT_TEST_PERSON],
          funnelsFilter: {
            funnelWindowInterval: 30,
            funnelWindowIntervalUnit: "day",
            funnelOrderType: "ordered",
          },
          breakdownFilter: {
            breakdown: "user_role",
            breakdown_type: "person",
          },
        },
      },
    },
  ];

  for (const spec of specs) {
    const saved = await upsertInsight(projectId, dashboard.id, existingInsights, spec);
    console.log(`  ✓ ${spec.name} (insight #${saved.id})`);
  }

  console.log(`\nDone! Open your PostHog dashboard:\n${HOST}/project/${projectId}/dashboard/${dashboard.id}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
