import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
  ColumnLabels,
  DailyColumns,
  DataTable,
  Funnel,
  GroupedPercentBars,
  Legend,
  RateColumns,
  SERIES,
  StackedShare,
  fmtPct,
  pct,
  type Column,
  type DayPoint,
} from "@/components/charts";
import { requireSession } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.insights.metadataTitle };
}
export const dynamic = "force-dynamic";

type FunnelRow = {
  role: "all" | "founder" | "investor";
  signed_up: number;
  profile: number;
  viewed: number;
  interested: number;
  matched: number;
  connected: number;
};
type Overview = {
  generated_at: string;
  top_funnel: { visitors: number; signup_viewed: number; signups_tracked: number };
  funnel: FunnelRow[] | null;
  kpi: {
    card_actions: number;
    interested_actions: number;
    real_matches: number;
    connections: number;
    median_hours_to_match: number | null;
    active_7d: number;
    returning_users: number;
  };
  fit_buckets: { bucket: number; actions: number; interested: number }[] | null;
  action_mix: { role: string; pass: number; save: number; interested: number }[] | null;
  daily: DayPoint[] | null;
};

const EMPTY_ROW = (role: FunnelRow["role"]): FunnelRow => ({
  role, signed_up: 0, profile: 0, viewed: 0, interested: 0, matched: 0, connected: 0,
});

function Card({ title, question, children }: { title: string; question: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[28px] border border-line bg-white/60 p-6 sm:p-8">
      <h2 className="font-display text-3xl leading-tight">{title}</h2>
      <p className="mt-1 text-sm text-ink-soft">{question}</p>
      <div className="mt-7">{children}</div>
    </section>
  );
}

function Kpi({ label, value, detail, meaning }: { label: React.ReactNode; value: string; detail: string; meaning: string }) {
  return (
    <div className="flex flex-col bg-paper p-6">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{label}</p>
      <p className="mt-4 font-display text-5xl leading-none">{value}</p>
      <p className="mt-2 font-mono text-xs text-ink-soft">{detail}</p>
      <p className="mt-4 text-sm leading-snug text-ink-soft">{meaning}</p>
    </div>
  );
}

export default async function InsightsPage() {
  const { supabase, isAdmin } = await requireSession();
  const { locale, d } = await getDictionary();
  // Team-only page; the DB function also refuses non-admins.
  if (!isAdmin) notFound();
  const [{ data, error }, { data: onb }] = await Promise.all([
    supabase.rpc("analytics_overview"),
    supabase.rpc("onboarding_steps"),
  ]);
  const onbRows = (onb ?? []) as { role: string; step: number; users: number }[];
  const onbSteps = (role: string, labels: readonly string[]) =>
    labels.map((label, i) => ({
      label,
      hint: d.insights.funnel.step.replace("{n}", String(i + 1)),
      value: Number(onbRows.find((r) => r.role === role && r.step === i + 1)?.users ?? 0),
    }));

  if (error || !data) {
    return (
      <main className="mx-auto max-w-5xl px-5 py-16">
        <p className="rounded-xl border border-signal/40 bg-signal/10 px-4 py-3 text-sm">{d.insights.loadFailed}</p>
      </main>
    );
  }

  const o = data as Overview;
  const funnel = o.funnel ?? [];
  const all = funnel.find((r) => r.role === "all") ?? EMPTY_ROW("all");
  const founder = funnel.find((r) => r.role === "founder") ?? EMPTY_ROW("founder");
  const investor = funnel.find((r) => r.role === "investor") ?? EMPTY_ROW("investor");
  const k = o.kpi;
  const t = o.top_funnel;

  const activation = [
    { label: d.insights.funnel.signedUp, hint: d.insights.funnel.signedUpHint, value: all.signed_up },
    { label: d.insights.funnel.completedProfile, hint: d.insights.funnel.completedProfileHint, value: all.profile },
    { label: d.insights.funnel.viewedCard, hint: d.insights.funnel.viewedCardHint, value: all.viewed },
    { label: d.insights.funnel.pressedInterested, hint: d.insights.funnel.pressedInterestedHint, value: all.interested },
    { label: d.insights.funnel.gotMatch, hint: d.insights.funnel.gotMatchHint, value: all.matched },
    { label: d.insights.funnel.connected, hint: d.insights.funnel.connectedHint, value: all.connected },
  ];
  const acquisition = [
    { label: d.insights.funnel.visitedLanding, hint: d.insights.funnel.visitedLandingHint, value: t.visitors },
    { label: d.insights.funnel.openedSignup, hint: d.insights.funnel.openedSignupHint, value: t.signup_viewed },
    { label: d.insights.funnel.trackedSignups, hint: d.insights.funnel.trackedSignupsHint, value: t.signups_tracked },
  ];

  const roleSteps: [string, keyof FunnelRow][] = [
    [d.insights.funnel.completedProfile, "profile"],
    [d.insights.funnel.viewedCard, "viewed"],
    [d.insights.funnel.pressedInterested, "interested"],
    [d.insights.funnel.gotMatch, "matched"],
    [d.insights.funnel.connected, "connected"],
  ];

  const bucketLabel = ["0–24", "25–49", "50–74", "75–100"];
  const buckets: Column[] = [0, 25, 50, 75].map((b, i) => {
    const row = (o.fit_buckets ?? []).find((x) => x.bucket === b);
    const n = row?.actions ?? 0;
    const rate = pct(row?.interested ?? 0, n);
    return {
      label: `${bucketLabel[i]}%`,
      value: rate,
      caption: (n === 1 ? d.insights.columns.card : d.insights.columns.cards).replace("{n}", String(n)),
      tip: n
        ? d.insights.columns.fitTip
            .replace("{bucket}", bucketLabel[i])
            .replace("{interested}", String(row!.interested))
            .replace("{total}", String(n))
            .replace("{rate}", fmtPct(rate))
        : d.insights.columns.fitNoActions.replace("{bucket}", bucketLabel[i]),
    };
  });

  const mix = o.action_mix ?? [];
  const mixRow = (role: string) => mix.find((m) => m.role === role) ?? { pass: 0, save: 0, interested: 0 };

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-5 pb-24 pt-10">
      <header>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">{d.insights.eyebrow}</p>
        <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.8rem)] leading-[0.95] tracking-tight">
          {d.insights.title}
        </h1>
        <p className="mt-4 max-w-3xl text-ink-soft">
          {d.insights.intro}
        </p>
      </header>

      {/* KPI row */}
      <div className="grid gap-px overflow-hidden rounded-[28px] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label={d.insights.kpiConnections}
          value={String(k.connections)}
          detail={d.insights.kpiConnectionsDetail.replace("{n}", String(k.real_matches))}
          meaning={d.insights.kpiConnectionsMeaning}
        />
        <Kpi
          label={d.insights.kpiProfile}
          value={fmtPct(pct(all.profile, all.signed_up))}
          detail={d.insights.kpiProfileDetail.replace("{done}", String(all.profile)).replace("{total}", String(all.signed_up))}
          meaning={d.insights.kpiProfileMeaning}
        />
        <Kpi
          label={d.insights.kpiInterest}
          value={fmtPct(pct(k.interested_actions, k.card_actions))}
          detail={d.insights.kpiInterestDetail.replace("{interested}", String(k.interested_actions)).replace("{actions}", String(k.card_actions))}
          meaning={d.insights.kpiInterestMeaning}
        />
        <Kpi
          label={
            <span className="inline-flex items-center gap-1">
              {d.insights.kpiInterestToMatch} <ArrowRight className="size-3" aria-hidden />
            </span>
          }
          value={fmtPct(pct(all.matched, all.interested))}
          detail={d.insights.kpiInterestToMatchDetail.replace("{matched}", String(all.matched)).replace("{interested}", String(all.interested))}
          meaning={d.insights.kpiInterestToMatchMeaning}
        />
        <Kpi
          label={d.insights.kpiTimeToMatch}
          value={k.median_hours_to_match === null ? "—" : `${k.median_hours_to_match} h`}
          detail={d.insights.kpiTimeDetail}
          meaning={d.insights.kpiTimeMeaning}
        />
        <Kpi
          label={d.insights.kpiActive}
          value={String(k.active_7d)}
          detail={d.insights.kpiActiveDetail.replace("{returning}", String(k.returning_users))}
          meaning={d.insights.kpiActiveMeaning}
        />
        <Kpi
          label={
            <span className="inline-flex items-center gap-1">
              {d.insights.kpiLandingToSignup} <ArrowRight className="size-3" aria-hidden />
            </span>
          }
          value={fmtPct(pct(t.signups_tracked, t.visitors))}
          detail={d.insights.kpiLandingDetail.replace("{signups}", String(t.signups_tracked)).replace("{visitors}", String(t.visitors))}
          meaning={d.insights.kpiLandingMeaning}
        />
        <Kpi
          label={d.insights.kpiMatchToConnection}
          value={fmtPct(pct(k.connections, k.real_matches))}
          detail={d.insights.kpiMatchDetail.replace("{connections}", String(k.connections)).replace("{matches}", String(k.real_matches))}
          meaning={d.insights.kpiMatchMeaning}
        />
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr]">
        <Card
          title={d.insights.activationTitle}
          question={d.insights.activationQuestion}
        >
          <Funnel steps={activation} />
          <DataTable
            head={[d.insights.columns.step, d.insights.columns.people, d.insights.columns.fromPrevious, d.insights.columns.fromFirst]}
            rows={activation.map((s, i) => [
              s.label,
              s.value,
              i ? fmtPct(pct(s.value, activation[i - 1].value)) : "—",
              fmtPct(pct(s.value, activation[0].value)),
            ])}
          />
        </Card>

        <Card title={d.insights.acquisitionTitle} question={d.insights.acquisitionQuestion}>
          <Funnel steps={acquisition} />
          <p className="mt-5 text-sm text-ink-soft">
            {d.insights.acquisitionNote}
          </p>
          <DataTable
            head={[d.insights.columns.step, d.insights.columns.browsers, d.insights.columns.fromPrevious]}
            rows={acquisition.map((s, i) => [s.label, s.value, i ? fmtPct(pct(s.value, acquisition[i - 1].value)) : "—"])}
          />
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Card title={d.insights.onboardingFoundersTitle} question={d.insights.onboardingFoundersQuestion}>
          <Funnel steps={onbSteps("founder", d.insights.onboardingFounderSteps)} />
        </Card>
        <Card title={d.insights.onboardingInvestorsTitle} question={d.insights.onboardingInvestorsQuestion}>
          <Funnel steps={onbSteps("investor", d.insights.onboardingInvestorSteps)} />
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Card
          title={d.insights.sideTitle}
          question={d.insights.sideQuestion}
        >
          <Legend
            items={[
              { label: d.insights.foundersLegend.replace("{n}", String(founder.signed_up)), color: SERIES.founder },
              { label: d.insights.investorsLegend.replace("{n}", String(investor.signed_up)), color: SERIES.investor },
            ]}
          />
          <div className="mt-5">
            <GroupedPercentBars
              rows={roleSteps.map(([label, key]) => ({
                label,
                values: [
                  { key: d.insights.columns.founders, color: SERIES.founder, value: pct(founder[key] as number, founder.signed_up), note: `${founder[key]} / ${founder.signed_up}` },
                  { key: d.insights.columns.investors, color: SERIES.investor, value: pct(investor[key] as number, investor.signed_up), note: `${investor[key]} / ${investor.signed_up}` },
                ],
              }))}
            />
          </div>
          <DataTable
            head={[d.insights.columns.step, d.insights.columns.founders, d.insights.columns.investors]}
            rows={roleSteps.map(([label, key]) => [label, `${founder[key]} / ${founder.signed_up}`, `${investor[key]} / ${investor.signed_up}`])}
          />
        </Card>

        <Card
          title={d.insights.fitTitle}
          question={d.insights.fitQuestion}
        >
          <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-soft">{d.insights.fitRateLabel}</p>
          <RateColumns columns={buckets} color={SERIES.interested} />
          <ColumnLabels columns={buckets} />
          <DataTable
            head={d.insights.fitHead}
            rows={buckets.map((b) => [b.label, b.caption, fmtPct(b.value)])}
          />
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        <Card title={d.insights.mixTitle} question={d.insights.mixQuestion}>
          <Legend
            items={[
              { label: d.common.pass, color: SERIES.pass },
              { label: d.common.save, color: SERIES.save },
              { label: d.common.interested, color: SERIES.interested },
            ]}
          />
          <div className="mt-5">
            <StackedShare
              rows={(["founder", "investor"] as const).map((role) => {
                const m = mixRow(role);
                return {
                  label: role === "founder" ? d.insights.columns.founders : d.insights.columns.investors,
                  segments: [
                    { key: d.common.pass, color: SERIES.pass, value: m.pass },
                    { key: d.common.save, color: SERIES.save, value: m.save },
                    { key: d.common.interested, color: SERIES.interested, value: m.interested },
                  ],
                };
              })}
            />
          </div>
          <DataTable
            head={d.insights.mixHead}
            rows={(["founder", "investor"] as const).map((r) => {
              const m = mixRow(r);
              return [r, m.pass, m.save, m.interested];
            })}
          />
        </Card>

        <Card title={d.insights.activityTitle} question={d.insights.activityQuestion}>
          <DailyColumns days={o.daily ?? []} />
          <DataTable
            head={d.insights.activityHead}
            rows={(o.daily ?? []).map((d) => [d.day, d.active, d.signups, d.matches])}
          />
        </Card>
      </div>

      <p className="text-xs text-ink-soft">
        {d.insights.updated.replace("{date}", new Date(o.generated_at).toLocaleString(locale))}
      </p>
    </main>
  );
}
