"use client";

import { Check, Lock } from "lucide-react";
import { usd, type InvestorCard, type StartupCard } from "@/lib/catalog";
import { BattleBadges } from "@/components/battle-badges";
import {
  geographyLabel,
  industryLabel,
  investorTypeLabel,
  stageLabel,
  tractionLabel,
} from "@/lib/i18n/labels";
import { useI18n } from "@/lib/i18n/client";
import type { Fit } from "@/lib/scoring";

export function DemoBadge() {
  const { d } = useI18n();
  return (
    <span
      className="rounded-full border border-dashed border-current px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] opacity-70"
      title={d.cards.demoTitle}
    >
      {d.common.demo}
    </span>
  );
}

function FitBadge({ fit }: { fit: Fit }) {
  const { d } = useI18n();
  return (
    <span className="rounded-full bg-signal/15 px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-signal">
      {d.common.fit.replace("{score}", String(fit.score))}
    </span>
  );
}

function Reasons({ fit, dark = false }: { fit: Fit; dark?: boolean }) {
  if (!fit.reasons.length) return null;
  return (
    <ul className="mt-5 flex flex-wrap gap-1.5 text-[11px]">
      {fit.reasons.map((r) => (
        <li
          key={r}
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${dark ? "bg-paper/10 text-paper/80" : "bg-moss/10 text-moss"}`}
        >
          <Check className="size-3 shrink-0" strokeWidth={3} aria-hidden /> {r}
        </li>
      ))}
    </ul>
  );
}

function LockedNote({ text }: { text: string }) {
  return (
    <p className="mt-5 flex items-center gap-2 rounded-xl border border-dashed border-current/30 px-3 py-2 text-xs opacity-70">
      <Lock className="size-3 shrink-0" aria-hidden />
      {text}
    </p>
  );
}

function CardLogo({ url, dark = false }: { url?: string; dark?: boolean }) {
  if (!url) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      loading="lazy"
      className={`size-14 shrink-0 rounded-2xl object-contain p-1 ring-1 ${
        dark ? "bg-paper/95 ring-paper/20" : "bg-paper ring-ink/10"
      }`}
    />
  );
}

export function StartupCardView({ s, fit, locked = true }: { s: StartupCard; fit?: Fit; locked?: boolean }) {
  const { d } = useI18n();
  return (
    <article className="rounded-[26px] border border-ink/15 bg-white p-6 shadow-[0_30px_60px_-30px_rgba(20,38,31,0.45)] sm:p-7">
      <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-soft">
        <span>{d.cards.startupLabel.replace("{stage}", stageLabel(d, s.stage))}</span>
        <span className="flex items-center gap-2">
          {s.is_demo && <DemoBadge />}
          {fit && <FitBadge fit={fit} />}
        </span>
      </div>
      {s.badges && (
        <div className="mt-4">
          <BattleBadges badges={s.badges} />
        </div>
      )}
      <div className="mt-5 flex items-center gap-4">
        <CardLogo url={s.logo_url} />
        <h2 className="font-display text-4xl leading-none">{s.name}</h2>
      </div>
      <p className="mt-3 text-ink-soft">{s.pitch}</p>
      {s.problem && <p className="mt-3 text-sm leading-relaxed text-ink-soft/90">{s.problem}</p>}
      <dl className="mt-6 grid grid-cols-2 gap-2.5 text-sm sm:grid-cols-3">
        {[
          [d.cards.industry, industryLabel(d, s.industry)],
          [d.cards.geography, geographyLabel(d, s.geography)],
          [d.cards.raising, s.funding_target_usd ? usd(s.funding_target_usd) : "—"],
          [d.cards.traction, tractionLabel(d, s.traction_range)],
          [d.cards.team, !s.team_size ? "—" : s.team_size === 1 ? d.cards.soloFounder : d.cards.people.replace("{count}", String(s.team_size))],
          [d.cards.wants, s.looking_for.map((t) => investorTypeLabel(d, t)).join(", ") || "—"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-paper px-3 py-2">
            <dt className="font-mono text-[10px] uppercase tracking-wider text-ink-soft">{k}</dt>
            <dd className="mt-0.5 font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {fit && <Reasons fit={fit} />}
      {locked && <LockedNote text={d.cards.founderLocked} />}
    </article>
  );
}

export function InvestorCardView({ i, fit, locked = true }: { i: InvestorCard; fit?: Fit; locked?: boolean }) {
  const { d } = useI18n();
  return (
    <article className="rounded-[26px] bg-moss p-6 text-paper shadow-[0_30px_60px_-30px_rgba(20,38,31,0.7)] sm:p-7">
      <div className="flex items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-paper/60">
        <span>{d.cards.investorLabel.replace("{type}", investorTypeLabel(d, i.investor_type))}</span>
        <span className="flex items-center gap-2">
          {i.is_demo && <DemoBadge />}
          {fit && <FitBadge fit={fit} />}
        </span>
      </div>
      <div className="mt-5 flex items-center gap-4">
        <CardLogo url={i.logo_url} dark />
        <h2 className="font-display text-4xl leading-none">{i.display_name}</h2>
      </div>
      <p className="mt-3 text-paper/75">{i.thesis}</p>
      <dl className="mt-6 grid grid-cols-2 gap-2.5 text-sm">
        {[
          [d.cards.ticket, i.ticket_min_usd ? `${usd(i.ticket_min_usd)}–${usd(i.ticket_max_usd)}` : "—"],
          [d.cards.stages, i.stages.map((s) => stageLabel(d, s)).join(", ")],
          [d.cards.sectors, i.industries.map((x) => industryLabel(d, x)).join(", ")],
          [d.cards.geography, i.geographies.map((x) => geographyLabel(d, x)).join(", ")],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-paper/10 px-3 py-2">
            <dt className="font-mono text-[10px] uppercase tracking-wider text-paper/50">{k}</dt>
            <dd className="mt-0.5 font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {i.portfolio && <p className="mt-4 text-sm text-paper/60">{d.cards.portfolio}: {i.portfolio}</p>}
      {fit && <Reasons fit={fit} dark />}
      {locked && <LockedNote text={d.cards.contactsLocked} />}
    </article>
  );
}
