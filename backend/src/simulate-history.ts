import { projectEmail } from "./accounts.js";
import { FOUNDER_PROJECTS } from "./datasets.js";
import { fitScore, founderFit, investorFit } from "./fit.js";
import { fnv1a, slug } from "./hash.js";
import {
  investorFromIndex,
  startupFromProject,
  type InvestorDraft,
  type StartupDraft,
} from "./personas.js";

type Role = "founder" | "investor";
type SyntheticUser = {
  id: string;
  role: Role;
  daysAgo: number;
  profileId: string;
  startup?: StartupDraft["card"];
  investor?: InvestorDraft["card"];
};
type SimEvent = {
  event: string;
  distinct_id: string;
  timestamp: string;
  properties: Record<string, unknown>;
};
type MatchPair = {
  a: SyntheticUser;
  b: SyntheticUser;
  id: string;
  kind: "founder_investor" | "founder_founder" | "investor_investor";
  daysAgo: number;
};

const DAYS = 60;
const FOUNDER_COUNT = 54;
const BATCH_SIZE = 100;
const HOST = (process.env.POSTHOG_HOST || "https://eu.i.posthog.com").replace(
  /\/+$/,
  "",
);
const API_KEY = process.env.POSTHOG_KEY?.trim() || process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
const DOMAIN =
  process.env.BOT_EMAIL_DOMAIN || process.env.SEED_EMAIL_DOMAIN || "bots.example.com";
const BASE_DAY = new Date();
BASE_DAY.setUTCHours(0, 0, 0, 0);
const events: SimEvent[] = [];

function timestamp(daysAgo: number, minuteOfDay: number): string {
  return new Date(
    BASE_DAY.getTime() -
      daysAgo * 86_400_000 +
      (8 * 60 + minuteOfDay) * 60_000,
  ).toISOString();
}

function userProperties(user: SyntheticUser) {
  return {
    distinct_id: user.id,
    user_id: user.id,
    user_role: user.role,
    is_test_user: false,
    is_synthetic_activity: true,
    $set: {
      user_role: user.role,
      is_test_user: false,
      is_synthetic_activity: true,
    },
    $set_once: {
      registration_date: timestamp(user.daysAgo, 0),
    },
  };
}

function addEvent(
  user: SyntheticUser,
  event: string,
  daysAgo: number,
  minuteOfDay: number,
  eventKey: string,
  properties: Record<string, unknown> = {},
) {
  const at = timestamp(daysAgo, minuteOfDay);
  events.push({
    event,
    distinct_id: user.id,
    timestamp: at,
    properties: {
      ...userProperties(user),
      $insert_id: `${user.id}:${event}:${eventKey}`,
      ...properties,
    },
  });
}

function profileProperties(viewer: SyntheticUser, target: SyntheticUser, score: number) {
  return {
    viewer_role: viewer.role,
    viewer_user_id: viewer.id,
    target_role: target.role,
    target_user_id: target.id,
    target_profile_id: target.profileId,
    direction: `${viewer.role}_to_${target.role}`,
    fit_score: score,
    is_demo_target: false,
  };
}

function deterministicPercent(key: string): number {
  return fnv1a(key) % 100;
}

function fit(viewer: SyntheticUser, target: SyntheticUser): number {
  if (viewer.role === "founder" && target.role === "investor") {
    return fitScore(viewer.startup!, target.investor!);
  }
  if (viewer.role === "investor" && target.role === "founder") {
    return fitScore(target.startup!, viewer.investor!);
  }
  if (viewer.role === "founder" && target.role === "founder") {
    return founderFit(viewer.startup!, target.startup!);
  }
  return investorFit(viewer.investor!, target.investor!);
}

function pairKey(a: SyntheticUser, b: SyntheticUser): string {
  return [a.id, b.id].sort().join(":");
}

function createUsers(): SyntheticUser[] {
  const projects = new Map<string, (typeof FOUNDER_PROJECTS)[number]>();
  for (const project of FOUNDER_PROJECTS) {
    projects.set(projectEmail(project, DOMAIN), project);
  }
  const founders = [...projects.values()].slice(0, FOUNDER_COUNT);
  if (founders.length < 12) {
    throw new Error(
      `Need at least 12 unique BotFactory founder projects; found ${founders.length}.`,
    );
  }

  const founderCards = founders.map((project) =>
    startupFromProject(project, projectEmail(project, DOMAIN)),
  );
  const investorCount = Math.ceil(founders.length / 3);
  const investors = Array.from({ length: investorCount }, (_, index) =>
    investorFromIndex(index + 1),
  );
  const users: SyntheticUser[] = [];
  let founderIndex = 0;
  let investorIndex = 0;
  const count = founders.length + investors.length;

  for (let index = 0; index < count; index += 1) {
    const daysAgo = 58 - Math.floor((index * 56) / (count - 1));
    if (index % 4 === 3 && investorIndex < investors.length) {
      const email = `inv-${investorIndex + 1}@${DOMAIN}`;
      const persona = investors[investorIndex];
      users.push({
        id: `bot:${email}`,
        role: "investor",
        daysAgo,
        profileId: `bot-card-${slug(email)}`,
        investor: persona.card,
      });
      investorIndex += 1;
    } else if (founderIndex < founders.length) {
      const project = founders[founderIndex];
      const email = projectEmail(project, DOMAIN);
      users.push({
        id: `bot:${email}`,
        role: "founder",
        daysAgo,
        profileId: `bot-card-${slug(project.id)}`,
        startup: founderCards[founderIndex].card,
      });
      founderIndex += 1;
    }
  }
  return users;
}

function createMatches(users: SyntheticUser[]): MatchPair[] {
  const founders = users.filter(
    (user) => user.role === "founder" && user.daysAgo >= 15,
  );
  const investors = users.filter(
    (user) => user.role === "investor" && user.daysAgo >= 15,
  );
  const pairs: MatchPair[] = [];
  const usedFounders = new Set<string>();

  for (const [index, investor] of investors.entries()) {
    const founder = founders.find((candidate) => !usedFounders.has(candidate.id));
    if (!founder) break;
    usedFounders.add(founder.id);
    pairs.push({
      a: founder,
      b: investor,
      id: `bot-match-fi-${String(index + 1).padStart(3, "0")}`,
      kind: "founder_investor",
      daysAgo: Math.max(
        1,
        Math.min(founder.daysAgo, investor.daysAgo) - 2 - (index % 3),
      ),
    });
  }

  const peerFounders = founders.filter((founder) => !usedFounders.has(founder.id));
  for (let index = 0; index + 1 < peerFounders.length && index < 8; index += 2) {
    const a = peerFounders[index];
    const b = peerFounders[index + 1];
    pairs.push({
      a,
      b,
      id: `bot-match-ff-${String(index / 2 + 1).padStart(3, "0")}`,
      kind: "founder_founder",
      daysAgo: Math.max(
        1,
        Math.min(a.daysAgo, b.daysAgo) - 2 - (index % 3),
      ),
    });
  }
  return pairs;
}

function recordRegistrations(users: SyntheticUser[]) {
  for (const user of users) {
    addEvent(
      user,
      "registration_completed",
      user.daysAgo,
      0,
      "registration",
    );
  }
}

function recordDailyActivity(users: SyntheticUser[], matches: MatchPair[]) {
  const matchedTargets = new Set(
    matches.flatMap(({ a, b }) => [pairKey(a, b)]),
  );
  const swiped = new Set<string>();

  for (const user of users) {
    for (let daysAfterRegistration = 1; daysAfterRegistration <= user.daysAgo; daysAfterRegistration += 1) {
      const chance =
        daysAfterRegistration <= 7
          ? 20
          : daysAfterRegistration <= 30
            ? 18
            : 12;
      if (
        deterministicPercent(`${user.id}:activity:${daysAfterRegistration}`) >=
        chance
      ) {
        continue;
      }

      const eventDaysAgo = user.daysAgo - daysAfterRegistration;
      let candidates =
        user.role === "founder"
          ? users.filter((target) => target.role === "investor")
          : users.filter((target) => target.role === "founder");
      if (
        user.role === "founder" &&
        deterministicPercent(`${user.id}:same-side:${daysAfterRegistration}`) < 20
      ) {
        candidates = users.filter(
          (target) => target.role === "founder" && target.id !== user.id,
        );
      }

      const ordered = candidates
        .filter((target) => target.id !== user.id)
        .sort(
          (a, b) =>
            fnv1a(`${user.id}:${daysAfterRegistration}:${a.id}`) -
            fnv1a(`${user.id}:${daysAfterRegistration}:${b.id}`),
        );
      const viewed = ordered.slice(0, Math.min(2, ordered.length));

      for (const [position, target] of viewed.entries()) {
        const score = fit(user, target);
        const props = profileProperties(user, target, score);
        const eventKey = `activity:${daysAfterRegistration}:view:${position}:${target.id}`;
        addEvent(
          user,
          "profile_viewed",
          eventDaysAgo,
          20 + position * 2,
          eventKey,
          { ...props, position },
        );

        if (matchedTargets.has(pairKey(user, target))) continue;
        const actionKey = pairKey(user, target);
        if (swiped.has(actionKey)) continue;
        if (
          deterministicPercent(`${eventKey}:swipe`) >=
          (position === 0 ? 58 : 25)
        ) {
          continue;
        }
        swiped.add(actionKey);
        const action = deterministicPercent(`${eventKey}:action`);
        const actionEvent =
          action < 45
            ? "profile_saved"
            : action < 80
              ? "profile_rejected"
              : "profile_interested";
        addEvent(
          user,
          actionEvent,
          eventDaysAgo,
          21 + position * 2,
          `activity:${daysAfterRegistration}:action:${target.id}`,
          props,
        );
      }
    }
  }
}

function recordMatchesAndConversations(matches: MatchPair[]) {
  for (const [index, match] of matches.entries()) {
    const { a, b, daysAgo, id, kind } = match;
    for (const [user, target, offset] of [
      [a, b, 0],
      [b, a, 10],
    ] as const) {
      const props = profileProperties(user, target, fit(user, target));
      addEvent(
        user,
        "profile_viewed",
        daysAgo,
        20 + offset,
        `${id}:view`,
        { ...props, position: 0 },
      );
      addEvent(
        user,
        "profile_interested",
        daysAgo,
        22 + offset,
        `${id}:interested`,
        props,
      );
    }

    for (const [user, target] of [
      [a, b],
      [b, a],
    ] as const) {
      addEvent(
        user,
        "match_created",
        daysAgo,
        30,
        `${id}:match`,
        {
          match_id: id,
          match_type: kind,
          user_1_role: user.role,
          user_2_role: target.role,
        },
      );
    }

    const startsConversation = index % 10 < 7;
    const becomesBilateral = index % 10 < 5;
    if (!startsConversation) continue;

    const firstSender = index % 2 === 0 ? a : b;
    const secondSender = firstSender.id === a.id ? b : a;
    const firstMessageDaysAgo = Math.max(0, daysAgo - 1);
    const secondMessageDaysAgo = Math.max(0, daysAgo - 2);
    const sameDay = secondMessageDaysAgo === firstMessageDaysAgo;

    addEvent(
      firstSender,
      "chat_opened",
      firstMessageDaysAgo,
      120,
      `${id}:chat:${firstSender.id}`,
      { match_id: id, match_type: kind },
    );
    addEvent(
      firstSender,
      "message_sent",
      firstMessageDaysAgo,
      125,
      `${id}:message:${firstSender.id}`,
      {
        match_id: id,
        match_type: kind,
        sender_user_id: firstSender.id,
        sender_role: firstSender.role,
        is_first_message_in_match: true,
        is_first_message_by_sender: true,
        became_bilateral: false,
      },
    );

    if (becomesBilateral) {
      addEvent(
        secondSender,
        "chat_opened",
        secondMessageDaysAgo,
        sameDay ? 130 : 120,
        `${id}:chat:${secondSender.id}`,
        { match_id: id, match_type: kind },
      );
      addEvent(
        secondSender,
        "message_sent",
        secondMessageDaysAgo,
        sameDay ? 135 : 125,
        `${id}:message:${secondSender.id}`,
        {
          match_id: id,
          match_type: kind,
          sender_user_id: secondSender.id,
          sender_role: secondSender.role,
          is_first_message_in_match: false,
          is_first_message_by_sender: true,
          became_bilateral: true,
        },
      );
    }
  }
}

function summarize() {
  const counts = new Map<string, number>();
  for (const item of events) {
    counts.set(item.event, (counts.get(item.event) ?? 0) + 1);
  }
  return Object.fromEntries([...counts.entries()].sort());
}

async function submit() {
  if (!API_KEY) throw new Error("Missing POSTHOG_KEY or NEXT_PUBLIC_POSTHOG_KEY.");

  const batches = [];
  for (let index = 0; index < events.length; index += BATCH_SIZE) {
    batches.push(events.slice(index, index + BATCH_SIZE));
  }
  for (const [index, batch] of batches.entries()) {
    const response = await fetch(`${HOST}/batch/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: API_KEY,
        historical_migration: true,
        batch,
      }),
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(
        `PostHog rejected batch ${index + 1}/${batches.length} (${response.status}): ${body}`,
      );
    }
  }
  console.log(
    `Submitted ${events.length} labeled synthetic events in ${batches.length} batches to ${HOST}.`,
  );
}

async function main() {
  const users = createUsers();
  const matches = createMatches(users);
  recordRegistrations(users);
  recordDailyActivity(users, matches);
  recordMatchesAndConversations(matches);
  events.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  console.log(
    JSON.stringify(
      {
        period_days: DAYS,
        users: users.length,
        founders: users.filter((user) => user.role === "founder").length,
        investors: users.filter((user) => user.role === "investor").length,
        matches: matches.length,
        total_events: events.length,
        event_counts: summarize(),
      },
      null,
      2,
    ),
  );

  if (process.argv.includes("--dry-run")) return;
  await submit();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
