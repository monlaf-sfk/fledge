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
import { fitScore, founderFit, investorFit } from "@/lib/scoring";
import { requireOnboarded } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";
import { LikesActions } from "./likes-actions";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.likes.metadataTitle };
}

export default async function LikesPage() {
  const { supabase, userId, role, ownCardId } = await requireOnboarded();
  const { d } = await getDictionary();
  const founder = role === "founder";

  // Likes arrive on the user's own card from any role: investors and other founders like a
  // startup; founders and other investors like an investor profile.
  const [{ data: own }, incoming, ownSwipes] = await Promise.all([
    founder
      ? supabase.from("startups").select(STARTUP_COLUMNS).eq("id", ownCardId!).single()
      : supabase.from("investor_profiles").select(INVESTOR_COLUMNS).eq("id", ownCardId!).single(),
    supabase
      .from("swipes")
      .select("actor_id")
      .eq(founder ? "startup_id" : "investor_id", ownCardId!)
      .eq("action", "interested"),
    supabase.from("swipes").select("investor_id, startup_id").eq("actor_id", userId),
  ]);
  const ownCard = own as unknown as StartupCard | InvestorCard | null;

  // Cards the user already answered (any action) are not "new likes"; a mutual Interested is a
  // match and lives in Matches.
  const actedTargetIds = new Set(
    (ownSwipes.data ?? []).flatMap((row) => [row.investor_id, row.startup_id]).filter((id): id is string => Boolean(id)),
  );

  const actorIds = Array.from(new Set((incoming.data ?? []).map((row) => row.actor_id)));
  type Liker = { kind: "investor"; card: InvestorCard } | { kind: "startup"; card: StartupCard };
  let items: Liker[] = [];
  if (actorIds.length > 0) {
    const [{ data: inv }, { data: st }] = await Promise.all([
      supabase.from("investor_profiles").select(INVESTOR_COLUMNS).in("owner_id", actorIds),
      supabase.from("startups").select(STARTUP_COLUMNS).in("owner_id", actorIds),
    ]);
    items = [
      ...((inv ?? []) as unknown as InvestorCard[]).map((card) => ({ kind: "investor" as const, card })),
      ...((st ?? []) as unknown as StartupCard[]).map((card) => ({ kind: "startup" as const, card })),
    ].filter((x) => !x.card.is_demo && x.card.id !== ownCardId && !actedTargetIds.has(x.card.id));
  }

  const badges = await loadStartupBadges(
    supabase,
    items.filter((x) => x.kind === "startup").map((x) => x.card.id),
  );

  return (
    <main className="mx-auto max-w-6xl px-5 pb-24 pt-10">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
        {d.likes.eyebrow.replace("{count}", String(items.length))}
      </p>
      <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.8rem)] leading-[0.95] tracking-tight">
        {d.likes.titleA} <em className="italic text-signal">{d.likes.titleB}</em>
      </h1>

      {items.length === 0 ? (
        <div className="mt-10 rounded-[26px] border-2 border-dashed border-ink/20 p-10 text-center">
          <p className="text-ink-soft">{d.likes.empty}</p>
          <Link href="/discover" className="mt-6 inline-block rounded-full bg-ink px-5 py-3 font-medium text-paper hover:bg-signal">
            {d.common.goToDiscover}
          </Link>
        </div>
      ) : (
        <div className="mt-10 grid gap-8 md:grid-cols-2">
          {items.map((x) => {
            const fit =
              x.kind === "investor"
                ? founder
                  ? fitScore(ownCard as StartupCard, x.card, d)
                  : investorFit(ownCard as InvestorCard, x.card, d)
                : founder
                  ? founderFit(ownCard as StartupCard, x.card, d)
                  : fitScore(x.card, ownCard as InvestorCard, d);
            return (
              <div key={x.card.id} className="space-y-3">
                {x.kind === "investor" ? (
                  <InvestorCardView i={x.card} fit={fit} />
                ) : (
                  <StartupCardView s={attachStartupBadges(x.card, badges)} fit={fit} />
                )}
                <LikesActions targetId={x.card.id} targetKind={x.kind} score={fit.score} />
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
