import type { Metadata } from "next";
import { ArrowRight, Heart, Star, X } from "lucide-react";
import { loadFeeds, type FeedMode } from "@/lib/feed";
import { requireOnboarded } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";
import { Deck } from "./deck";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.discover.metadataTitle };
}

export default async function DiscoverPage() {
  const session = await requireOnboarded();
  const { d } = await getDictionary();
  const feeds = await loadFeeds(session, d);
  // Keep the existing default: founders see investors first, investors see founders first.
  const initialMode: FeedMode = session.role === "founder" ? "investors" : "founders";

  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-5 pb-24 pt-10 lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="lg:sticky lg:top-28 lg:self-start">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">{d.discover.eyebrow}</p>
        <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.8rem)] leading-[0.95] tracking-tight">
          {session.role === "founder" ? d.discover.titleMixedFounder : d.discover.titleMixedInvestor}
        </h1>
        <p className="mt-5 max-w-sm text-ink-soft">{d.discover.intro}</p>
        <ul className="mt-8 space-y-2 text-sm text-ink-soft">
          <li>
            <b className="text-ink">{d.common.pass}</b>{" "}
            {d.discover.passExplain.replace("{key}", "")} <X className="inline size-3 align-[-2px]" aria-hidden />.
          </li>
          <li>
            <b className="text-ink">{d.common.save}</b>{" "}
            {d.discover.saveExplain.replace("{key}", "")} <Star className="inline size-3 align-[-2px]" aria-hidden />.
          </li>
          <li>
            <b className="text-ink">{d.common.interested}</b>{" "}
            {d.discover.interestedExplain.replace("{key}", "")} <Heart className="inline size-3 align-[-2px]" aria-hidden />.
          </li>
        </ul>
        <a
          href="/onboarding"
          className="mt-8 block max-w-sm rounded-2xl border border-dashed border-signal/50 bg-signal/5 p-4 text-sm transition hover:bg-signal/10"
        >
          <b>{session.role === "founder" ? d.discover.addContactsFounder : d.discover.addContactsInvestor}</b>
          <span className="flex items-center gap-1 text-ink-soft">
            {d.discover.addContactsHint}
            <ArrowRight className="size-3" aria-hidden />
          </span>
        </a>
      </aside>
      <section>
        <Deck feeds={feeds} initialMode={initialMode} />
      </section>
    </main>
  );
}
