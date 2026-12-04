import type { Metadata } from "next";
import { getMatchView, loadMatches, type MatchListItem } from "@/lib/matches";
import { requireOnboarded } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";
import { industryLabel, investorTypeLabel, stageLabel } from "@/lib/i18n/labels";
import { MatchesList } from "./matches-list";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.matches.metadataTitle };
}

export default async function MatchesPage() {
  const session = await requireOnboarded();
  const { d } = await getDictionary();
  const matches = await loadMatches(session);

  const items: MatchListItem[] = matches.flatMap((match) => {
    const view = getMatchView(match, session.role, session.userId, session.ownCardId);
    if (!view) return [];
    const founderName = view.otherRole === "founder" ? view.card.private?.founder_name : null;
    const subtitle =
      view.otherRole === "founder"
        ? [stageLabel(d, view.card.stage), industryLabel(d, view.card.industry), founderName]
            .filter(Boolean)
            .join(" · ")
        : [
            investorTypeLabel(d, view.card.investor_type),
            view.card.industries.slice(0, 3).map((x) => industryLabel(d, x)).join(", "),
          ]
            .filter(Boolean)
            .join(" · ");
    return [{
      id: match.id,
      title: view.otherRole === "founder" ? view.card.name : view.card.display_name,
      subtitle,
      isDemo: view.isDemo,
      otherRole: view.otherRole,
    }];
  });

  return (
    <main className="mx-auto max-w-4xl px-5 pb-24 pt-10">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">{d.matches.eyebrow.replace("{count}", String(items.length))}</p>
      <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.8rem)] leading-[0.95] tracking-tight">
        {d.matches.titleA} <em className="italic text-signal">{d.matches.titleB}</em>
      </h1>

      <MatchesList items={items} />
    </main>
  );
}
