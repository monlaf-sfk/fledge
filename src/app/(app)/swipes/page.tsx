import type { Metadata } from "next";
import Link from "next/link";
import { InvestorCardView, StartupCardView } from "@/components/cards";
import {
  INVESTOR_COLUMNS,
  STARTUP_COLUMNS,
  type InvestorCard,
  type StartupCard,
} from "@/lib/catalog";
import { attachStartupBadges, loadStartupBadges } from "@/lib/badges";
import { fitScore, founderFit, investorFit, type Fit } from "@/lib/scoring";
import { requireOnboarded } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.swipes.metadataTitle };
}

type SwipeRow = {
  startup_id: string | null;
  investor_id: string | null;
  startup: StartupCard | null;
  investor: InvestorCard | null;
};

type SwipeItem =
  | { kind: "startup"; card: StartupCard }
  | { kind: "investor"; card: InvestorCard };

export default async function SwipesPage({
  searchParams,
}: {
  searchParams: Promise<{ direction?: string }>;
}) {
  const { direction } = await searchParams;
  const action = direction === "pass" ? "pass" : "interested";
  const { supabase, userId, role } = await requireOnboarded();
  const { d } = await getDictionary();
  const founder = role === "founder";

  const [{ data: rows }, { data: ownStartup }, { data: ownInvestor }] = await Promise.all([
    supabase
      .from("swipes")
      .select(`startup_id, investor_id, startup:startups(${STARTUP_COLUMNS}), investor:investor_profiles(${INVESTOR_COLUMNS})`)
      .eq("actor_id", userId)
      .eq("action", action)
      .order("updated_at", { ascending: false }),
    supabase.from("startups").select(STARTUP_COLUMNS).eq("owner_id", userId).maybeSingle(),
    supabase.from("investor_profiles").select(INVESTOR_COLUMNS).eq("owner_id", userId).maybeSingle(),
  ]);

  const items: SwipeItem[] = ((rows ?? []) as unknown as SwipeRow[]).flatMap(
    (row): SwipeItem[] => {
      if (row.startup && row.startup.owner_id !== userId) {
        return [{ kind: "startup", card: row.startup }];
      }
      if (row.investor && row.investor.owner_id !== userId) {
        return [{ kind: "investor", card: row.investor }];
      }
      return [];
    },
  );

  const badges = await loadStartupBadges(
    supabase,
    items
      .filter((item): item is Extract<SwipeItem, { kind: "startup" }> => item.kind === "startup")
      .map((item) => item.card.id),
  );

  const tab = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      className={`rounded-full px-4 py-2 text-sm font-medium transition ${
        active ? "bg-ink text-paper" : "border border-line bg-white/60 text-ink-soft hover:border-ink hover:text-ink"
      }`}
    >
      {label}
    </Link>
  );

  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 pt-10">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
        {d.swipes.eyebrow.replace("{count}", String(items.length))}
      </p>
      <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.8rem)] leading-[0.95] tracking-tight">
        {action === "pass" ? d.swipes.titleLeft : d.swipes.titleRight}
      </h1>

      <div className="mt-6 flex flex-wrap gap-2">
        {tab("/swipes?direction=interested", d.swipes.tabRight, action === "interested")}
        {tab("/swipes?direction=pass", d.swipes.tabLeft, action === "pass")}
      </div>

      {items.length === 0 ? (
        <div className="mt-10 rounded-[26px] border-2 border-dashed border-ink/20 p-10 text-center">
          <p className="text-ink-soft">{action === "pass" ? d.swipes.emptyLeft : d.swipes.emptyRight}</p>
          <Link href="/discover" className="mt-6 inline-block rounded-full bg-ink px-5 py-3 font-medium text-paper hover:bg-signal">
            {d.common.goToDiscover}
          </Link>
        </div>
      ) : (
        <div className="mt-10 grid gap-8 md:grid-cols-2">
          {items.map((item) => {
            let fit: Fit | undefined;
            if (item.kind === "startup") {
              fit = founder && ownStartup
                ? founderFit(ownStartup as StartupCard, item.card, d)
                : !founder && ownInvestor
                  ? fitScore(item.card, ownInvestor as InvestorCard, d)
                  : undefined;
            } else {
              fit = founder && ownStartup
                ? fitScore(ownStartup as StartupCard, item.card, d)
                : !founder && ownInvestor
                  ? investorFit(ownInvestor as InvestorCard, item.card, d)
                  : undefined;
            }
            return (
              <div key={`${item.kind}:${item.card.id}`}>
                {item.kind === "startup" ? (
                  <StartupCardView s={attachStartupBadges(item.card, badges)} fit={fit} />
                ) : (
                  <InvestorCardView i={item.card} fit={fit} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
