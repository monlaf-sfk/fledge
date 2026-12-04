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
import { fitScore } from "@/lib/scoring";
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

  const [{ data: own }, incoming, ownSwipes, matches] = await Promise.all([
    founder
      ? supabase.from("startups").select(STARTUP_COLUMNS).eq("id", ownCardId!).single()
      : supabase.from("investor_profiles").select(INVESTOR_COLUMNS).eq("id", ownCardId!).single(),
    supabase
      .from("swipes")
      .select("actor_id")
      .eq(founder ? "startup_id" : "investor_id", ownCardId!)
      .eq("action", "interested"),
    supabase
      .from("swipes")
      .select(founder ? "investor_id" : "startup_id")
      .eq("actor_id", userId),
    supabase
      .from("matches")
      .select(founder ? "investor_id" : "startup_id")
      .eq(founder ? "startup_id" : "investor_id", ownCardId!),
  ]);
  const ownCard = own as unknown as StartupCard | InvestorCard | null;

  const actorIds = Array.from(new Set((incoming.data ?? []).map((row) => row.actor_id)));
  const actedTargetIds = new Set(
    (ownSwipes.data ?? [])
      .map((row) => {
        const target = row as unknown as { investor_id?: string; startup_id?: string };
        return founder ? target.investor_id : target.startup_id;
      })
      .filter((id): id is string => Boolean(id)),
  );
  const matchedTargetIds = new Set(
    (matches.data ?? [])
      .map((row) => {
        const target = row as unknown as { investor_id?: string; startup_id?: string };
        return founder ? target.investor_id : target.startup_id;
      })
      .filter((id): id is string => Boolean(id)),
  );

  let items: (InvestorCard | StartupCard)[] = [];
  if (actorIds.length > 0) {
    const { data } = founder
      ? await supabase
          .from("investor_profiles")
          .select(INVESTOR_COLUMNS)
          .in("owner_id", actorIds)
      : await supabase
          .from("startups")
          .select(STARTUP_COLUMNS)
          .in("owner_id", actorIds);
    items = ((data ?? []) as (InvestorCard | StartupCard)[])
      .filter((card) => !card.is_demo)
      .filter((card) => !matchedTargetIds.has(card.id) && !actedTargetIds.has(card.id));
  }

  const badges = await loadStartupBadges(
    supabase,
    founder ? [] : items.map((card) => card.id),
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
          {items.map((card) => {
            const fit = founder
              ? fitScore(ownCard as StartupCard, card as InvestorCard, d)
              : fitScore(card as StartupCard, ownCard as InvestorCard, d);
            return (
              <div key={card.id} className="space-y-3">
                {founder ? (
                  <InvestorCardView i={card as InvestorCard} fit={fit} />
                ) : (
                  <StartupCardView s={attachStartupBadges(card as StartupCard, badges)} fit={fit} />
                )}
                <LikesActions
                  targetId={card.id}
                  targetKind={founder ? "investor" : "startup"}
                  score={fit.score}
                />
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
