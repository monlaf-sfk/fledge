import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { InvestorCardView, StartupCardView } from "@/components/cards";
import { attachStartupBadges, loadStartupBadges } from "@/lib/badges";
import type { InvestorCard, StartupCard } from "@/lib/catalog";
import { getMatchView, loadMatch } from "@/lib/matches";
import { requireOnboarded } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";
import { Chat, type ChatMessage } from "./chat";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.matches.detailTitle };
}

function Detail({ label, value, href }: { label: string; value?: string; href?: boolean }) {
  if (!value) return null;
  return (
    <div>
      <dt className="font-mono text-[10px] uppercase tracking-wider text-ink-soft">{label}</dt>
      <dd className="mt-0.5 break-words">
        {href ? (
          <a href={value} target="_blank" rel="noopener noreferrer" className="underline decoration-signal decoration-2 underline-offset-4">
            {value.replace(/^https?:\/\//, "")}
          </a>
        ) : (
          value
        )}
      </dd>
    </div>
  );
}

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await requireOnboarded();
  const { d } = await getDictionary();
  const match = await loadMatch(session, id);
  if (!match) notFound();

  const view = getMatchView(match, session.role, session.userId, session.ownCardId);
  if (!view) notFound();

  let startupCard: StartupCard | null = null;
  let investorCard: InvestorCard | null = null;
  if (view.otherRole === "founder") {
    const badges = await loadStartupBadges(session.supabase, [view.card.id]);
    startupCard = attachStartupBadges(view.card, badges);
  } else {
    investorCard = view.card;
  }

  const { data: rows } = await session.supabase
    .from("messages")
    .select("id, body, sender_id, created_at")
    .eq("match_id", id)
    .order("created_at", { ascending: true })
    .limit(500);
  const messages: ChatMessage[] = (rows ?? []).map((m) => ({
    id: m.id,
    body: m.body,
    created_at: m.created_at,
    mine: m.sender_id === session.userId,
  }));

  const otherName = view.name;
  const demo = view.isDemo;
  const sp = view.otherRole === "founder" ? view.card.private : null;
  const ip = view.otherRole === "investor" ? view.card.private : null;

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-5 pb-24 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section className="space-y-5">
        <Link href="/matches" className="inline-flex items-center gap-1.5 text-sm text-ink-soft hover:text-ink">
          <ArrowLeft className="size-3.5" aria-hidden /> {d.matches.allMatches}
        </Link>
        {startupCard ? (
          <StartupCardView s={startupCard} locked={false} />
        ) : investorCard ? (
          <InvestorCardView i={investorCard} locked={false} />
        ) : null}
        <div className="rounded-3xl border-2 border-signal/40 bg-signal/5 p-6">
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-signal">{d.matches.unlocked}</p>
          <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2">
            {view.otherRole === "founder" ? (
              <>
                <Detail label={d.matches.founder} value={sp?.founder_name} />
                <Detail label={d.matches.contactEmail} value={sp?.contact_email} />
                <Detail label={d.matches.linkedin} value={sp?.linkedin_url} href />
                <Detail label={d.matches.deck} value={sp?.deck_url} href />
                <Detail label={d.matches.aboutFounder} value={sp?.founder_bio} />
                <Detail label={d.matches.metrics} value={sp?.detailed_metrics} />
              </>
            ) : (
              <>
                <Detail label={d.matches.contactEmail} value={ip?.contact_email} />
                <Detail label={d.matches.linkedin} value={ip?.linkedin_url} href />
                <Detail label={d.matches.website} value={ip?.website_url} href />
              </>
            )}
          </dl>
        </div>
      </section>
      <section className="lg:sticky lg:top-28 lg:self-start">
        <h1 className="mb-4 font-display text-3xl">{d.matches.chatWith.replace("{name}", otherName)}</h1>
        <Chat matchId={match.id} messages={messages} otherName={otherName} demo={demo} />
      </section>
    </main>
  );
}
