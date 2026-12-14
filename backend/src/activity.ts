import { loginAccount, signUpOrLogin, type AccountSession } from "./session.js";
import {
  collectAccountCandidates,
  type AccountCandidate,
  type InvestorRow,
  type StartupRow,
} from "./accounts.js";
import { FOUNDER_PROJECTS } from "./datasets.js";
import { errorText, isRateLimit } from "./errors.js";
import type { Config } from "./env.js";
import { createPosthog, createTracker, type Tracker } from "./events.js";
import { fitScore } from "./fit.js";
import { fnv1a, pick, pickMany } from "./hash.js";
import { ORCHESTRATOR } from "./personas.js";
import { recordView, swipeCard, type SwipeAction } from "./simulate.js";

const MAX_LOGGED_PROBLEMS = 20;

export type ActivityOptions = {
  // Which slice of managed accounts to process. Defaults to the current UTC hour modulo
  // buckets, so one invocation per hour covers a different slice when the crons are hourly.
  bucket?: number;
  buckets?: number;
  // Cap on sign-in requests per invocation. Supabase allows ~30 per 5 minutes per IP.
  limit?: number;
  now?: Date;
};

export type ActivityResult = {
  date: string;
  bucket: number;
  buckets: number;
  bucketAccounts: number;
  active: number;
  views: number;
  swipes: number;
  skipped: number;
  rateLimited: boolean;
  errors: string[];
  warnings: string[];
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function bucketFor(value: number, buckets: number): number {
  return ((value % buckets) + buckets) % buckets;
}

async function hasSwipe(
  account: AccountSession,
  kind: "startup" | "investor",
  id: string,
): Promise<boolean> {
  const column = kind === "startup" ? "startup_id" : "investor_id";
  const { data, error } = await account.client
    .from("swipes")
    .select("action")
    .eq("actor_id", account.userId)
    .eq(column, id)
    .maybeSingle();
  if (error)
    throw new Error(`swipe read failed for ${account.email}: ${error.message}`);
  return Boolean(data);
}

// A returning session: sign in, browse a couple of cards on the opposite side of the
// feed, and take one action only if that card has never been swiped. It never sends an
// Interested swipe, so daily activity cannot create matches or hide incoming likes.
async function runAccountSession(
  account: AccountSession,
  tracker: Tracker,
  candidate: AccountCandidate,
  startups: StartupRow[],
  investors: InvestorRow[],
  date: string,
): Promise<{ views: number; swipes: number }> {
  const seed = fnv1a(`${candidate.email}:${date}`);
  let views = 0;
  let swipes = 0;

  if (candidate.role === "founder") {
    const own = candidate.startup;
    if (!own) return { views, swipes };

    const viewed = pickMany(investors, seed, Math.min(2, investors.length));
    for (let position = 0; position < viewed.length; position += 1) {
      const row = viewed[position];
      await recordView(
        tracker,
        { kind: "investor", id: row.id },
        fitScore(own, row),
        position,
      );
      views += 1;
    }

    if (investors.length > 0) {
      const target = pick(investors, seed + 1);
      if (!(await hasSwipe(account, "investor", target.id))) {
        const action: SwipeAction = pick(["pass", "save"] as const, seed + 2);
        await swipeCard(
          account,
          tracker,
          { kind: "investor", id: target.id },
          action,
          fitScore(own, target),
        );
        swipes += 1;
      }
    }
    return { views, swipes };
  }

  // An investor account keeps the same fit shape as its card; a missing card falls back to
  // the orchestrator persona so the view still carries a realistic score.
  const own =
    investors.find((row) => row.owner_id === account.userId) ??
    ORCHESTRATOR.card;
  const viewed = pickMany(startups, seed, Math.min(2, startups.length));
  for (let position = 0; position < viewed.length; position += 1) {
    const row = viewed[position];
    await recordView(
      tracker,
      { kind: "startup", id: row.id },
      fitScore(row, own),
      position,
    );
    views += 1;
  }

  if (startups.length > 0) {
    const target = pick(startups, seed + 1);
    if (!(await hasSwipe(account, "startup", target.id))) {
      const action: SwipeAction = pick(["pass", "save"] as const, seed + 2);
      await swipeCard(
        account,
        tracker,
        { kind: "startup", id: target.id },
        action,
        fitScore(target, own),
      );
      swipes += 1;
    }
  }
  return { views, swipes };
}

export async function runActivity(
  config: Config,
  options: ActivityOptions = {},
): Promise<ActivityResult> {
  const now = options.now ?? new Date();
  const date = now.toISOString().slice(0, 10);
  const dayIndex = Math.floor(now.getTime() / 86_400_000);
  const buckets = clamp(options.buckets ?? config.activityBuckets, 1, 24);
  const bucket = bucketFor(options.bucket ?? now.getUTCHours(), buckets);
  const limit = clamp(options.limit ?? config.activityLimit, 1, 25);

  const result: ActivityResult = {
    date,
    bucket,
    buckets,
    bucketAccounts: 0,
    active: 0,
    views: 0,
    swipes: 0,
    skipped: 0,
    rateLimited: false,
    errors: [],
    warnings: [],
  };
  const problem = (list: string[], message: string) => {
    if (list.length < MAX_LOGGED_PROBLEMS) list.push(message);
  };

  const posthog = createPosthog(config.posthogKey, config.posthogHost);
  try {
    const orchestrator = await signUpOrLogin(
      config.supabaseUrl,
      config.supabaseAnonKey,
      config.passwordSecret,
      `orchestrator@${config.emailDomain}`,
      "Fledge Seed Fund",
      "investor",
    );

    const [startupRes, investorRes] = await Promise.all([
      orchestrator.client
        .from("startups")
        .select(
          "id, owner_id, name, industry, stage, geography, funding_target_usd",
        ),
      orchestrator.client
        .from("investor_profiles")
        .select(
          "id, owner_id, display_name, industries, stages, geographies, ticket_min_usd, ticket_max_usd, created_at",
        ),
    ]);
    if (startupRes.error)
      throw new Error(`startups read failed: ${startupRes.error.message}`);
    if (investorRes.error)
      throw new Error(`investors read failed: ${investorRes.error.message}`);

    const startups = (startupRes.data ?? []) as StartupRow[];
    const investors = (investorRes.data ?? []) as InvestorRow[];

    // The orchestrator returns every day as well; one view is enough to put a real
    // returning session into the event log.
    const orchestratorTracker = createTracker(
      orchestrator.client,
      orchestrator.userId,
      "investor",
      posthog,
    );
    await orchestratorTracker.pageview("/discover");
    const orchestratorLike =
      investors.find((row) => row.owner_id === orchestrator.userId) ??
      ORCHESTRATOR.card;
    if (startups.length > 0) {
      const startup = pick(startups, fnv1a(`${date}:orchestrator`));
      await recordView(
        orchestratorTracker,
        { kind: "startup", id: startup.id },
        fitScore(startup, orchestratorLike),
        0,
      );
      result.active += 1;
      result.views += 1;
    }

    const all = collectAccountCandidates(
      startups,
      investors,
      FOUNDER_PROJECTS,
      config.emailDomain,
      buckets,
    );

    const inBucket = all.filter((candidate) => candidate.bucket === bucket);
    result.bucketAccounts = inBucket.length;

    let selected = inBucket;
    if (selected.length > limit) {
      // Stable per-bucket order, but rotate the starting point by day so the cap never
      // starves the same accounts.
      const start = (dayIndex * limit) % selected.length;
      selected = [...selected.slice(start), ...selected.slice(0, start)].slice(
        0,
        limit,
      );
      result.skipped += inBucket.length - selected.length;
    }

    for (const candidate of selected) {
      let account: AccountSession;
      try {
        account = await loginAccount(
          config.supabaseUrl,
          config.supabaseAnonKey,
          config.passwordSecret,
          candidate.email,
          candidate.role,
        );
      } catch (error) {
        if (isRateLimit(error)) {
          result.rateLimited = true;
          problem(
            result.warnings,
            `rate limited at ${candidate.email}; the next invocation continues`,
          );
          break;
        }
        result.skipped += 1;
        problem(result.warnings, `${candidate.email}: ${errorText(error)}`);
        continue;
      }

      const tracker = createTracker(
        account.client,
        account.userId,
        candidate.role,
        posthog,
      );

      // The email and the card name are both derived values. If a user card reused a
      // persona or dataset name, never record activity under the wrong account.
      if (candidate.ownerId !== null && account.userId !== candidate.ownerId) {
        result.skipped += 1;
        problem(
          result.warnings,
          `${candidate.email}: signed-in user does not own the matched card`,
        );
        continue;
      }

      try {
        await tracker.pageview("/discover");
        const acted = await runAccountSession(
          account,
          tracker,
          candidate,
          startups,
          investors,
          date,
        );
        result.active += 1;
        result.views += acted.views;
        result.swipes += acted.swipes;
      } catch (error) {
        if (isRateLimit(error)) {
          result.rateLimited = true;
          problem(
            result.warnings,
            `rate limited at ${candidate.email}; the next invocation continues`,
          );
          break;
        }
        problem(result.errors, `${candidate.email}: ${errorText(error)}`);
      }
    }
  } finally {
    await posthog?.shutdown();
  }

  return result;
}
