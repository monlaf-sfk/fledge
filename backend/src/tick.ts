import nfactorialData from "../data/nfactorial-2025.json";
import realData from "../data/real-startups.json";
import { signUpOrLogin, type AccountSession } from "./session";
import { createPosthog, createTracker, type Tracker } from "./events";
import type { Config } from "./env";
import { fitScore } from "./fit";
import { pick, slug } from "./hash";
import { ensureInvestorCard, ensureStartupCard } from "./onboard";
import {
  investorFromIndex,
  ORCHESTRATOR,
  startupFromProject,
  type ProjectRow,
} from "./personas";
import {
  castVote,
  ensureBattle,
  findMatch,
  recordView,
  sendMessage,
  swipeCard,
} from "./simulate";

type StartupRow = {
  id: string;
  owner_id: string | null;
  name: string;
  industry: string;
  stage: string;
  geography: string;
  funding_target_usd: number;
};

type InvestorRow = {
  id: string;
  owner_id: string | null;
  display_name: string;
  industries: string[];
  stages: string[];
  geographies: string[];
  ticket_min_usd: number;
};

type InvestorLike = Pick<
  InvestorRow,
  "industries" | "stages" | "geographies" | "ticket_min_usd"
>;

export type TickResult = {
  dryRun: boolean;
  planned: string[];
  founders: { name: string; startupId: string; matchIds: string[] }[];
  investors: { displayName: string; cardId: string }[];
  matches: number;
  messages: number;
  errors: string[];
};

const FOUNDER_LINES = [
  "Thanks for reaching out — happy to walk you through the product this week.",
  "We just landed our first paying customers. Want the short deck?",
  "Appreciate the interest. What stage do you usually lead, and what cheque size?",
];

const INVESTOR_LINES = [
  "Saw your card in the feed — the wedge looks sharp. Open to a 20-minute call?",
  "What does the next milestone look like, and what would it take to hit it?",
  "Happy to make a few intros once I understand the traction better.",
];

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRateLimit(error: unknown): boolean {
  return /rate limit|too many|429/i.test(errorText(error));
}

function investorLike(row: InvestorRow | undefined): InvestorLike {
  if (row) return row;
  return {
    industries: ORCHESTRATOR.card.industries,
    stages: ORCHESTRATOR.card.stages,
    geographies: ORCHESTRATOR.card.geographies,
    ticket_min_usd: ORCHESTRATOR.card.ticket_min_usd,
  };
}

function projectEmail(project: ProjectRow, domain: string): string {
  return `bot-${slug(project.id)}@${domain}`;
}

export async function runTick(
  config: Config,
  options: { dryRun?: boolean; limit?: number } = {},
): Promise<TickResult> {
  const founders = [
    ...(nfactorialData as unknown as ProjectRow[]),
    ...(realData as unknown as ProjectRow[]),
  ];
  const limit = Math.max(1, Math.min(options.limit ?? config.dailyCount, 10));

  if (options.dryRun) {
    return {
      dryRun: true,
      planned: founders.slice(0, limit).map((project) => project.name),
      founders: [],
      investors: [],
      matches: 0,
      messages: 0,
      errors: [],
    };
  }

  const { supabaseUrl, supabaseAnonKey, passwordSecret, emailDomain } = config;
  const posthog = createPosthog(config.posthogKey, config.posthogHost);
  const result: TickResult = {
    dryRun: false,
    planned: [],
    founders: [],
    investors: [],
    matches: 0,
    messages: 0,
    errors: [],
  };

  const signUp = (email: string, name: string, role: "founder" | "investor") =>
    signUpOrLogin(
      supabaseUrl,
      supabaseAnonKey,
      passwordSecret,
      email,
      name,
      role,
    );

  // The orchestrator is a normal investor account. It reads the public card tables
  // (RLS lets any signed-in user do that) and provides the second side of matches.
  const orchestrator = await signUp(
    `orchestrator@${emailDomain}`,
    "Fledge Seed Fund",
    "investor",
  );
  const orchestratorCardId = await ensureInvestorCard(
    orchestrator,
    ORCHESTRATOR,
  );
  const orchestratorTracker = createTracker(
    orchestrator.client,
    orchestrator.userId,
    "investor",
    posthog,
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
        "id, owner_id, display_name, industries, stages, geographies, ticket_min_usd",
      ),
  ]);
  if (startupRes.error)
    throw new Error(`startups read failed: ${startupRes.error.message}`);
  if (investorRes.error)
    throw new Error(`investors read failed: ${investorRes.error.message}`);

  const startups = (startupRes.data ?? []) as StartupRow[];
  const investors = (investorRes.data ?? []) as InvestorRow[];
  const knownNames = new Set(
    startups.map((row) => row.name.trim().toLowerCase()),
  );
  const pending = founders.filter(
    (project) => !knownNames.has(project.name.trim().toLowerCase()),
  );
  result.planned = pending.slice(0, limit).map((project) => project.name);

  // Keep roughly one investor per three founders so the feed has both sides.
  let newInvestor: { account: AccountSession; tracker: Tracker; cardId: string } | null = null;
  const wantedInvestors = Math.max(
    1,
    Math.ceil((startups.length + pending.length) / 3),
  );
  if (investors.length < wantedInvestors && pending.length > 0) {
    try {
      const index = investors.length;
      const email = `inv-${index}@${emailDomain}`;
      const account = await signUp(email, `Investor ${index + 1}`, "investor");
      const draft = investorFromIndex(index);
      const cardId = await ensureInvestorCard(account, draft);
      const tracker = createTracker(
        account.client,
        account.userId,
        "investor",
        posthog,
      );
      await tracker.track("signup_completed", { role: "investor" });
      await tracker.track("profile_completed", {
        role: "investor",
        custom_industry: false,
        custom_industries: [],
      });
      newInvestor = { account, tracker, cardId };
      investors.push({
        id: cardId,
        owner_id: account.userId,
        display_name: draft.card.display_name,
        industries: draft.card.industries,
        stages: draft.card.stages,
        geographies: draft.card.geographies,
        ticket_min_usd: draft.card.ticket_min_usd,
      });
      result.investors.push({ displayName: draft.card.display_name, cardId });
    } catch (error) {
      result.errors.push(`investor: ${errorText(error)}`);
      if (isRateLimit(error)) {
        await posthog?.shutdown();
        return result;
      }
    }
  }

  const orchestratorRow = investors.find(
    (row) => row.id === orchestratorCardId,
  );
  const orchestratorLike = investorLike(orchestratorRow);

  for (const project of pending.slice(0, limit)) {
    try {
      const email = projectEmail(project, emailDomain);
      const account = await signUp(
        email,
        project.author || project.name,
        "founder",
      );
      const draft = startupFromProject(project, email);
      const startupId = await ensureStartupCard(account, draft);
      const tracker = createTracker(account.client, account.userId, "founder", posthog);

      await tracker.track("signup_completed", { role: "founder" });
      await tracker.track("onboarding_step", {
        role: "founder",
        step: 3,
        total: 6,
      });
      await tracker.track("profile_completed", {
        role: "founder",
        custom_industry: false,
        industry: draft.card.industry,
      });

      const ownCard = {
        industry: draft.card.industry,
        stage: draft.card.stage,
        geography: draft.card.geography,
        funding_target_usd: draft.card.funding_target_usd,
      };
      const seed = draft.card.name.length + startupId.length;
      const matchIds: string[] = [];

      // The founder browses a few investor cards, always including the orchestrator
      // so the reciprocal swipe below is guaranteed to produce a match.
      const others = investors.filter((row) => row.id !== orchestratorCardId);
      const viewed = others.slice(0, 3);
      let position = 0;
      for (const row of viewed) {
        await recordView(
          tracker,
          { kind: "investor", id: row.id },
          fitScore(ownCard, row),
          position,
        );
        position += 1;
      }

      await recordView(
        tracker,
        { kind: "investor", id: orchestratorCardId },
        fitScore(ownCard, orchestratorLike),
        position,
      );
      await swipeCard(
        account,
        tracker,
        { kind: "investor", id: orchestratorCardId },
        "interested",
        fitScore(ownCard, orchestratorLike),
      );

      if (newInvestor) {
        const row = investors.find((item) => item.id === newInvestor?.cardId);
        await recordView(
          tracker,
          { kind: "investor", id: newInvestor.cardId },
          fitScore(ownCard, investorLike(row)),
          1,
        );
        await swipeCard(
          account,
          tracker,
          { kind: "investor", id: newInvestor.cardId },
          "interested",
          fitScore(ownCard, investorLike(row)),
        );
      }

      const passed = others.find((row) => row.id !== newInvestor?.cardId);
      if (passed) {
        const action = pick(["pass", "save"] as const, seed);
        await swipeCard(
          account,
          tracker,
          { kind: "investor", id: passed.id },
          action,
          fitScore(ownCard, passed),
        );
      }

      // The investor side swipes the new startup: the second Interested swipe
      // creates the match inside the database trigger.
      await recordView(
        orchestratorTracker,
        { kind: "startup", id: startupId },
        fitScore(ownCard, orchestratorLike),
        0,
      );
      await swipeCard(
        orchestrator,
        orchestratorTracker,
        { kind: "startup", id: startupId },
        "interested",
        fitScore(ownCard, orchestratorLike),
      );

      const withOrchestrator = await findMatch(
        orchestrator,
        startupId,
        orchestratorCardId,
      );
      if (withOrchestrator) {
        matchIds.push(withOrchestrator);
        await sendMessage(
          account,
          tracker,
          withOrchestrator,
          pick(FOUNDER_LINES, seed),
        );
        await sendMessage(
          orchestrator,
          orchestratorTracker,
          withOrchestrator,
          pick(INVESTOR_LINES, seed),
        );
        result.messages += 2;
      }

      if (newInvestor) {
        const row = investors.find((item) => item.id === newInvestor?.cardId);
        const like = investorLike(row);
        await recordView(
          newInvestor.tracker,
          { kind: "startup", id: startupId },
          fitScore(ownCard, like),
          0,
        );
        await swipeCard(
          newInvestor.account,
          newInvestor.tracker,
          { kind: "startup", id: startupId },
          "interested",
          fitScore(ownCard, like),
        );
        const withNew = await findMatch(
          newInvestor.account,
          startupId,
          newInvestor.cardId,
        );
        if (withNew && !matchIds.includes(withNew)) {
          matchIds.push(withNew);
          await sendMessage(
            account,
            tracker,
            withNew,
            pick(FOUNDER_LINES, seed + 1),
          );
          await sendMessage(
            newInvestor.account,
            newInvestor.tracker,
            withNew,
            pick(INVESTOR_LINES, seed + 1),
          );
          result.messages += 2;
        }
      }

      result.matches += matchIds.length;
      result.founders.push({ name: draft.card.name, startupId, matchIds });
    } catch (error) {
      result.errors.push(`${project.name}: ${errorText(error)}`);
      if (isRateLimit(error)) break;
    }
  }

  // Startup Battle: one vote from the orchestrator keeps the weekly board moving.
  try {
    const battleId = await ensureBattle(orchestrator);
    if (battleId) {
      const { data: candidates } = await orchestrator.client
        .from("daily_battle_candidates")
        .select("startup_id")
        .eq("battle_id", battleId);
      const candidate = (candidates ?? [])[0] as
        { startup_id: string } | undefined;
      if (candidate)
        await castVote(orchestrator, battleId, candidate.startup_id);
    }
  } catch (error) {
    result.errors.push(`battle: ${errorText(error)}`);
  }

  await posthog?.shutdown();
  return result;
}
