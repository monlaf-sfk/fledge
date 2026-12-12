import nfactorial2026 from "../data/nfactorial-2026.json" with { type: "json" };
import nfactorialData from "../data/nfactorial-2025.json" with { type: "json" };
import realData from "../data/real-startups.json" with { type: "json" };
import { loginAccount, signUpOrLogin, type AccountSession } from "./session.js";
import { createPosthog, createTracker, type Tracker } from "./events.js";
import type { Config } from "./env.js";
import { fitScore, founderFit, investorFit } from "./fit.js";
import { pick, slug } from "./hash.js";
import { ensureInvestorCard, ensureStartupCard } from "./onboard.js";
import {
  investorFromIndex,
  ORCHESTRATOR,
  startupFromProject,
  type ProjectRow,
} from "./personas.js";
import {
  castVote,
  ensureBattle,
  findMatch,
  mirrorMatch,
  recordView,
  sendMessage,
  swipeCard,
} from "./simulate.js";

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
  ticket_max_usd: number;
};

type InvestorLike = Pick<
  InvestorRow,
  "industries" | "stages" | "geographies" | "ticket_min_usd" | "ticket_max_usd"
>;

export type TickResult = {
  dryRun: boolean;
  planned: string[];
  founders: { name: string; startupId: string; matchIds: string[] }[];
  investors: { displayName: string; cardId: string }[];
  matches: number;
  likes: number;
  messages: number;
  errors: string[];
  warnings: string[];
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

const PEER_FOUNDER_LINES = [
  "Fellow founder here — your wedge overlaps with a problem we hit. Want to compare notes?",
  "We are in the same space. Open to swapping learnings on distribution?",
  "Saw your card in the peer feed. Would be good to compare go-to-market notes.",
];

const PEER_INVESTOR_LINES = [
  "Good to meet another fund in the region. Happy to compare deal flow.",
  "We look at similar stages — open to sharing notes on the current pipeline?",
  "Useful to know who else is active here. Want to keep each other in the loop?",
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
    ticket_max_usd: ORCHESTRATOR.card.ticket_max_usd,
  };
}

function projectEmail(project: ProjectRow, domain: string): string {
  return `bot-${slug(project.id)}@${domain}`;
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

// Existing investor cards are seeded personas created by an earlier run. The display
// name is derived deterministically from the index, so it is enough to recover the
// account email without storing any credentials.
async function investorAccountFor(
  config: Config,
  row: InvestorRow,
): Promise<AccountSession | null> {
  for (let index = 1; index <= 40; index += 1) {
    if (investorFromIndex(index).card.display_name !== row.display_name)
      continue;
    try {
      return await loginAccount(
        config.supabaseUrl,
        config.supabaseAnonKey,
        config.passwordSecret,
        `inv-${index}@${config.emailDomain}`,
        "investor",
      );
    } catch {
      // A real investor can share a persona name. Keep looking for an account account.
    }
  }
  return null;
}

export async function runTick(
  config: Config,
  options: { dryRun?: boolean; limit?: number } = {},
): Promise<TickResult> {
  const founders = [
    ...(nfactorial2026 as unknown as ProjectRow[]),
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
      likes: 0,
      messages: 0,
      errors: [],
      warnings: [],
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
    likes: 0,
    messages: 0,
    errors: [],
    warnings: [],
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
        "id, owner_id, display_name, industries, stages, geographies, ticket_min_usd, ticket_max_usd",
      ),
  ]);
  if (startupRes.error)
    throw new Error(`startups read failed: ${startupRes.error.message}`);
  if (investorRes.error)
    throw new Error(`investors read failed: ${investorRes.error.message}`);

  const startups = (startupRes.data ?? []) as StartupRow[];
  const investors = (investorRes.data ?? []) as InvestorRow[];
  const knownNames = new Set(startups.map((row) => normalizeName(row.name)));
  const pending = founders.filter(
    (project) => !knownNames.has(normalizeName(project.name)),
  );
  result.planned = pending.slice(0, limit).map((project) => project.name);

  // Peer matching needs to log in as a founder created from a dataset row, so keep
  // the dataset row indexed by the card name the seeder produced.
  const projectsByName = new Map<string, ProjectRow>();
  // The dataset can list one project twice (Megan is 2025-2 and 2025-23). The seeder
  // creates the first one, so keep the first row to recover the right account email.
  for (const project of founders) {
    const key = normalizeName(project.name);
    if (!projectsByName.has(key)) projectsByName.set(key, project);
  }
  const createdFounders = new Map<string, { account: AccountSession; tracker: Tracker }>();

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
      await tracker.product("registration_completed", {
        created_at: new Date().toISOString(),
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
        ticket_max_usd: draft.card.ticket_max_usd,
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

  // Investor ↔ investor networking: the orchestrator and the fresh investor match
  // with each other, so the peer feed and chat have a same-role conversation.
  if (newInvestor) {
    try {
      const newRow = investors.find((row) => row.id === newInvestor?.cardId);
      if (newRow) {
        const newLike = investorLike(newRow);
        const seed = newInvestor.cardId.length + orchestratorCardId.length;
        await recordView(
          orchestratorTracker,
          { kind: "investor", id: newInvestor.cardId },
          investorFit(orchestratorLike, newLike),
          0,
        );
        await swipeCard(
          orchestrator,
          orchestratorTracker,
          { kind: "investor", id: newInvestor.cardId },
          "interested",
          investorFit(orchestratorLike, newLike),
        );
        await recordView(
          newInvestor.tracker,
          { kind: "investor", id: orchestratorCardId },
          investorFit(newLike, orchestratorLike),
          0,
        );
        await swipeCard(
          newInvestor.account,
          newInvestor.tracker,
          { kind: "investor", id: orchestratorCardId },
          "interested",
          investorFit(newLike, orchestratorLike),
        );
        const peerMatch = await findMatch(newInvestor.account, {
          kind: "investor_investor",
          a: newInvestor.cardId,
          b: orchestratorCardId,
        });
        if (peerMatch) {
          await mirrorMatch(
            newInvestor.tracker,
            orchestratorTracker,
            peerMatch,
          );
          result.matches += 1;
          await sendMessage(
            orchestrator,
            orchestratorTracker,
            peerMatch.id,
            pick(INVESTOR_LINES, seed),
          );
          await sendMessage(
            newInvestor.account,
            newInvestor.tracker,
            peerMatch.id,
            pick(PEER_INVESTOR_LINES, seed),
          );
          result.messages += 2;
        }
      }
    } catch (error) {
      result.warnings.push(`investor peer match: ${errorText(error)}`);
    }
  }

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
      await tracker.product("registration_completed", {
        created_at: new Date().toISOString(),
      });

      const ownCard = {
        industry: draft.card.industry,
        stage: draft.card.stage,
        geography: draft.card.geography,
        funding_target_usd: draft.card.funding_target_usd,
      };
      const seed = draft.card.name.length + startupId.length;
      const matchIds: string[] = [];

      // Pick the one-sided liker before the founder's own swipes. The founder must
      // not swipe this investor at all, or the like would stop being one-sided.
      let liker: { account: AccountSession; tracker: Tracker; row: InvestorRow } | null = null;
      if (newInvestor) {
        const row = investors.find((item) => item.id === newInvestor?.cardId);
        if (row)
          liker = { account: newInvestor.account, tracker: newInvestor.tracker, row };
      } else {
        const candidates = investors.filter(
          (row) => row.id !== orchestratorCardId && row.owner_id !== null,
        );
        for (const row of candidates) {
          const likerAccount = await investorAccountFor(config, row);
          if (!likerAccount) continue;
          liker = {
            account: likerAccount,
            tracker: createTracker(
              likerAccount.client,
              likerAccount.userId,
              "investor",
              posthog,
            ),
            row,
          };
          break;
        }
      }

      // The founder browses a few investor cards, always including the orchestrator
      // so the reciprocal swipe below is guaranteed to produce a match.
      const others = investors.filter(
        (row) => row.id !== orchestratorCardId && row.id !== liker?.row.id,
      );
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

      const withOrchestrator = await findMatch(orchestrator, {
        kind: "founder_investor",
        startupId,
        investorId: orchestratorCardId,
      });
      if (withOrchestrator) {
        await mirrorMatch(orchestratorTracker, tracker, withOrchestrator);
        matchIds.push(withOrchestrator.id);
        await sendMessage(
          account,
          tracker,
          withOrchestrator.id,
          pick(FOUNDER_LINES, seed),
        );
        await sendMessage(
          orchestrator,
          orchestratorTracker,
          withOrchestrator.id,
          pick(INVESTOR_LINES, seed),
        );
        result.messages += 2;
      }

      // Founder ↔ founder networking: log in as an earlier seeded founder and let it
      // reciprocate the Interested swipe. Only dataset-backed cards have a known
      // account email, so real user cards are never touched.
      let peer: { account: AccountSession; tracker: Tracker; row: StartupRow } | null = null;
      const peerCandidates = startups.filter(
        (row) =>
          row.id !== startupId &&
          row.owner_id !== null &&
          row.owner_id !== account.userId &&
          projectsByName.has(normalizeName(row.name)),
      );
      if (peerCandidates.length > 0) {
        const peerRow = pick(peerCandidates, seed);
        const peerProject = projectsByName.get(normalizeName(peerRow.name));
        if (peerProject) {
          try {
            const reused = createdFounders.get(peerRow.id);
            const peerAccount =
              reused?.account ??
              (await loginAccount(
                supabaseUrl,
                supabaseAnonKey,
                passwordSecret,
                projectEmail(peerProject, emailDomain),
                "founder",
              ));
            const peerTracker =
              reused?.tracker ??
              createTracker(peerAccount.client, peerAccount.userId, "founder", posthog);

            await recordView(
              tracker,
              { kind: "startup", id: peerRow.id },
              founderFit(ownCard, peerRow),
              position + 1,
            );
            await swipeCard(
              account,
              tracker,
              { kind: "startup", id: peerRow.id },
              "interested",
              founderFit(ownCard, peerRow),
            );
            await recordView(
              peerTracker,
              { kind: "startup", id: startupId },
              founderFit(peerRow, ownCard),
              0,
            );
            await swipeCard(
              peerAccount,
              peerTracker,
              { kind: "startup", id: startupId },
              "interested",
              founderFit(peerRow, ownCard),
            );

            const peerMatch = await findMatch(peerAccount, {
              kind: "founder_founder",
              a: startupId,
              b: peerRow.id,
            });
            if (peerMatch && !matchIds.includes(peerMatch.id)) {
              await mirrorMatch(peerTracker, tracker, peerMatch);
              matchIds.push(peerMatch.id);
              await sendMessage(
                account,
                tracker,
                peerMatch.id,
                pick(FOUNDER_LINES, seed + 1),
              );
              await sendMessage(
                peerAccount,
                peerTracker,
                peerMatch.id,
                pick(PEER_FOUNDER_LINES, seed),
              );
              result.messages += 2;
            }
            peer = { account: peerAccount, tracker: peerTracker, row: peerRow };
          } catch (error) {
            result.warnings.push(
              `peer match ${peerRow.name}: ${errorText(error)}`,
            );
          }
        }
      }

      // One-sided incoming like: the investor likes the new startup, but the founder
      // never swipes back. This is what fills the founder's Likes page.
      if (liker) {
        const score = fitScore(ownCard, liker.row);
        await recordView(
          liker.tracker,
          { kind: "startup", id: startupId },
          score,
          0,
        );
        await swipeCard(
          liker.account,
          liker.tracker,
          { kind: "startup", id: startupId },
          "interested",
          score,
        );
        result.likes += 1;
      }

      // The peer founder likes the fresh investor one-sided, filling the investor's
      // Likes page without turning it into a match.
      if (peer && newInvestor) {
        const newRow = investors.find((row) => row.id === newInvestor?.cardId);
        if (newRow) {
          const score = fitScore(peer.row, newRow);
          await recordView(
            peer.tracker,
            { kind: "investor", id: newRow.id },
            score,
            1,
          );
          await swipeCard(
            peer.account,
            peer.tracker,
            { kind: "investor", id: newRow.id },
            "interested",
            score,
          );
          result.likes += 1;
        }
      }

      // One more action for the mix. `others` already excludes the liker, so this
      // pass/save cannot hide the incoming like on the Likes page.
      if (others.length > 0) {
        const row = pick(others, seed);
        const action = pick(["pass", "save"] as const, seed);
        await swipeCard(
          account,
          tracker,
          { kind: "investor", id: row.id },
          action,
          fitScore(ownCard, row),
        );
      }

      startups.push({
        id: startupId,
        owner_id: account.userId,
        name: draft.card.name,
        industry: draft.card.industry,
        stage: draft.card.stage,
        geography: draft.card.geography,
        funding_target_usd: draft.card.funding_target_usd,
      });
      createdFounders.set(startupId, { account, tracker });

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
