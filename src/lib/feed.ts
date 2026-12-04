import {
  INVESTOR_COLUMNS,
  STARTUP_COLUMNS,
  type InvestorCard,
  type StartupCard,
} from "./catalog";
import { attachStartupBadges, loadStartupBadges } from "./badges";
import { fitScore, founderFit, investorFit, type Fit } from "./scoring";
import type { Session } from "./session";
import type { Dictionary } from "./i18n/dictionaries";

export type FeedItem =
  | { kind: "investor"; card: InvestorCard; fit: Fit }
  | { kind: "startup"; card: StartupCard; fit: Fit };

export type FeedMode = "founders" | "investors";
export type FeedBundle = Record<FeedMode, FeedItem[]>;

async function addBadges(session: Session, items: FeedItem[]): Promise<FeedItem[]> {
  const startupIds = items
    .filter((item): item is Extract<FeedItem, { kind: "startup" }> => item.kind === "startup")
    .map((item) => item.card.id);
  if (startupIds.length === 0) return items;

  const badges = await loadStartupBadges(session.supabase, startupIds);
  return items.map((item) =>
    item.kind === "startup"
      ? { ...item, card: attachStartupBadges(item.card, badges) }
      : item,
  );
}

function ranked(items: FeedItem[]): FeedItem[] {
  return items.sort(
    (a, b) => b.fit.score - a.fit.score || Number(a.card.is_demo) - Number(b.card.is_demo),
  );
}

// Ranked Discover feed for both categories. A user can discover the other side of the
// marketplace and peers with the same role. Existing exclusion rules apply per target:
// anything already Passed, Saved or marked Interested never appears again.
export async function loadFeeds(session: Session, d: Dictionary): Promise<FeedBundle> {
  const { supabase, userId, role, ownCardId } = session;
  const { data: swipes } = await supabase
    .from("swipes")
    .select("startup_id, investor_id")
    .eq("actor_id", userId);

  const seenStartups = new Set<string>();
  const seenInvestors = new Set<string>();
  for (const swipe of swipes ?? []) {
    if (swipe.startup_id) seenStartups.add(swipe.startup_id);
    if (swipe.investor_id) seenInvestors.add(swipe.investor_id);
  }

  if (role === "founder") {
    const [{ data: own }, { data: startups }, { data: investors }] = await Promise.all([
      supabase.from("startups").select(STARTUP_COLUMNS).eq("id", ownCardId!).single(),
      supabase.from("startups").select(STARTUP_COLUMNS),
      supabase.from("investor_profiles").select(INVESTOR_COLUMNS),
    ]);
    const me = own as StartupCard;

    const founderItems: FeedItem[] = ((startups ?? []) as StartupCard[])
      .filter((card) => card.id !== ownCardId && card.owner_id !== userId && !seenStartups.has(card.id))
      .map((card) => ({ kind: "startup" as const, card, fit: founderFit(me, card, d) }));

    const investorItems: FeedItem[] = ((investors ?? []) as InvestorCard[])
      .filter((card) => card.owner_id !== userId && !seenInvestors.has(card.id))
      .map((card) => ({ kind: "investor" as const, card, fit: fitScore(me, card, d) }));

    const [founders, investorsFeed] = await Promise.all([
      addBadges(session, founderItems),
      addBadges(session, investorItems),
    ]);
    return { founders: ranked(founders), investors: ranked(investorsFeed) };
  }

  const [{ data: own }, { data: startups }, { data: investors }] = await Promise.all([
    supabase.from("investor_profiles").select(INVESTOR_COLUMNS).eq("id", ownCardId!).single(),
    supabase.from("startups").select(STARTUP_COLUMNS),
    supabase.from("investor_profiles").select(INVESTOR_COLUMNS),
  ]);
  const me = own as InvestorCard;

  const founderItems: FeedItem[] = ((startups ?? []) as StartupCard[])
    .filter((card) => card.owner_id !== userId && !seenStartups.has(card.id))
    .map((card) => ({ kind: "startup" as const, card, fit: fitScore(card, me, d) }));

  const investorItems: FeedItem[] = ((investors ?? []) as InvestorCard[])
    .filter((card) => card.id !== ownCardId && card.owner_id !== userId && !seenInvestors.has(card.id))
    .map((card) => ({ kind: "investor" as const, card, fit: investorFit(me, card, d) }));

  const [founders, investorsFeed] = await Promise.all([
    addBadges(session, founderItems),
    addBadges(session, investorItems),
  ]);
  return { founders: ranked(founders), investors: ranked(investorsFeed) };
}
