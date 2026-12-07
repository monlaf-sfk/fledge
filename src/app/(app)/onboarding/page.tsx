import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { ActionForm } from "@/components/action-form";
import { MoneyField, SelectWithOther } from "@/components/form-client";
import { ChipGroup, Section, Select, TextArea, TextField, opts } from "@/components/form-controls";
import { ImageUploadField } from "@/components/image-upload";
import {
  GEOGRAPHIES,
  INDUSTRIES,
  INVESTOR_COLUMNS,
  INVESTOR_TYPES,
  isListedGeography,
  isListedIndustry,
  OTHER_INDUSTRY,
  STAGES,
  STARTUP_COLUMNS,
  TRACTION_RANGES,
  type InvestorCard,
  type StartupCard,
} from "@/lib/catalog";
import { requireSession } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";
import { saveFounder, saveInvestor } from "./actions";
import { OnboardingWizard } from "./wizard";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.onboarding.metadataTitle };
}

export default async function OnboardingPage() {
  const { supabase, role, ownCardId, email, fullName, userId } = await requireSession();
  const { d } = await getDictionary();
  const editing = Boolean(ownCardId);

  // New users get the 4-step wizard; the full form below is for editing and optional details.
  if (!editing) {
    return (
      <main className="mx-auto max-w-6xl px-5 pb-24 pt-10">
        <OnboardingWizard role={role} firstName={fullName.split(" ")[0]} userId={userId} email={email} />
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl px-5 pb-24 pt-10">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
        {d.onboarding.editProfile}
      </p>
      <h1 className="mt-4 font-display text-[clamp(2.4rem,6vw,4rem)] leading-[0.95] tracking-tight">
        {role === "founder" ? (
          <>
            {d.onboarding.founderTitleA} <em className="italic text-signal">{d.onboarding.founderTitleB}</em>
          </>
        ) : (
          <>
            {d.onboarding.investorTitleA} <em className="italic text-signal">{d.onboarding.investorTitleB}</em>
          </>
        )}
      </h1>
      <p className="mt-4 max-w-xl text-ink-soft">
        {role === "founder" ? d.onboarding.founderIntro : d.onboarding.investorIntro}
      </p>
      <div className="mt-10">
        {role === "founder" ? (
          <FounderForm supabase={supabase} ownCardId={ownCardId} email={email} />
        ) : (
          <InvestorForm supabase={supabase} ownCardId={ownCardId} email={email} />
        )}
      </div>
    </main>
  );
}

type FormProps = {
  supabase: Awaited<ReturnType<typeof requireSession>>["supabase"];
  ownCardId: string | null;
  email: string;
};

async function FounderForm({ supabase, ownCardId, email }: FormProps) {
  const { d } = await getDictionary();
  let s: Partial<StartupCard> = {};
  let p: Record<string, string> = {};
  if (ownCardId) {
    const [{ data: card }, { data: priv }] = await Promise.all([
      supabase.from("startups").select(STARTUP_COLUMNS).eq("id", ownCardId).single(),
      supabase.from("startup_private").select("*").eq("startup_id", ownCardId).maybeSingle(),
    ]);
    s = (card as StartupCard | null) ?? {};
    p = (priv as Record<string, string> | null) ?? {};
  }

  return (
    <ActionForm
      action={saveFounder}
      submitLabel={
        ownCardId ? (
          d.onboarding.saveChanges
        ) : (
          <>
            {d.onboarding.saveAndDiscover}
            <ArrowRight className="size-5" aria-hidden />
          </>
        )
      }
      pendingLabel={d.common.saving}
    >
      <Section title={d.onboarding.startupCard} note={d.onboarding.startupCardNote}>
        <ImageUploadField
          kind="logo"
          name="logo_url"
          initialUrl={s.logo_url}
          label={d.onboarding.startupLogo}
          hint={d.onboarding.startupLogoHint}
        />
        <TextField label={d.onboarding.name} name="name" defaultValue={s.name} required maxLength={80} />
        <TextField
          label={d.onboarding.pitch}
          name="pitch"
          defaultValue={s.pitch}
          required
          maxLength={140}
          hint={d.onboarding.pitchHint}
        />
        <TextArea label={d.onboarding.problem} name="problem" defaultValue={s.problem} maxLength={600} />
        <div className="grid gap-5 sm:grid-cols-2">
          <SelectWithOther
            label={d.onboarding.industry}
            name="industry"
            otherName="industry_other"
            defaultValue={!s.industry ? "" : isListedIndustry(s.industry) ? s.industry : OTHER_INDUSTRY}
            otherValue={s.industry && !isListedIndustry(s.industry) ? s.industry : ""}
            options={[...opts(INDUSTRIES, d.catalog.industries), { value: OTHER_INDUSTRY, label: d.common.other }]}
            placeholder={d.onboarding.industryPlaceholder}
          />
          <Select label={d.onboarding.stage} name="stage" defaultValue={s.stage ?? ""} options={opts(STAGES, d.catalog.stages)} placeholder={d.common.choose} required />
          <SelectWithOther
            label={d.onboarding.geography}
            name="geography"
            otherName="geography_other"
            defaultValue={!s.geography ? "" : isListedGeography(s.geography) ? s.geography : OTHER_INDUSTRY}
            otherValue={s.geography && !isListedGeography(s.geography) ? s.geography : ""}
            options={[...opts(GEOGRAPHIES, d.catalog.geographies), { value: OTHER_INDUSTRY, label: d.common.other }]}
            placeholder={d.onboarding.geographyPlaceholder}
          />
          <Select label={d.onboarding.traction} name="traction_range" defaultValue={s.traction_range ?? ""} options={opts(TRACTION_RANGES, d.catalog.traction)} placeholder={d.common.choose} required />
          <MoneyField label={d.onboarding.fundingTarget} name="funding_target_usd" defaultValue={s.funding_target_usd} placeholder="300,000" />
          <TextField label={d.onboarding.teamSize} name="team_size" inputMode="numeric" pattern="[0-9]*" maxLength={3} defaultValue={s.team_size} placeholder="5" required />
        </div>
        <ChipGroup
          label={d.onboarding.lookingFor}
          name="looking_for"
          options={opts(INVESTOR_TYPES, d.catalog.investorTypes)}
          defaultValues={s.looking_for}
        />
      </Section>

      <Section title={d.onboarding.unlockedMatch} note={d.onboarding.onlyMatchedInvestors}>
        <TextArea label={d.onboarding.aboutYou} name="founder_bio" defaultValue={p.founder_bio} maxLength={600} placeholder={d.onboarding.aboutPlaceholder} />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label={d.onboarding.linkedin} name="linkedin_url" defaultValue={p.linkedin_url} placeholder="linkedin.com/in/…" />
          <TextField label={d.onboarding.contactEmail} name="contact_email" type="email" defaultValue={p.contact_email ?? email} />
        </div>
        <TextField label={d.onboarding.deck} name="deck_url" defaultValue={p.deck_url} placeholder={d.onboarding.deckPlaceholder} />
        <TextArea label={d.onboarding.metrics} name="detailed_metrics" defaultValue={p.detailed_metrics} maxLength={600} placeholder={d.onboarding.metricsPlaceholder} />
      </Section>
    </ActionForm>
  );
}

async function InvestorForm({ supabase, ownCardId, email }: FormProps) {
  const { d } = await getDictionary();
  let i: Partial<InvestorCard> = {};
  let p: Record<string, string> = {};
  if (ownCardId) {
    const [{ data: card }, { data: priv }] = await Promise.all([
      supabase.from("investor_profiles").select(INVESTOR_COLUMNS).eq("id", ownCardId).single(),
      supabase.from("investor_private").select("*").eq("investor_id", ownCardId).maybeSingle(),
    ]);
    i = (card as InvestorCard | null) ?? {};
    p = (priv as Record<string, string> | null) ?? {};
  }

  return (
    <ActionForm
      action={saveInvestor}
      submitLabel={
        ownCardId ? (
          d.onboarding.saveChanges
        ) : (
          <>
            {d.onboarding.saveAndDiscover}
            <ArrowRight className="size-5" aria-hidden />
          </>
        )
      }
      pendingLabel={d.common.saving}
    >
      <Section title={d.onboarding.investorCard} note={d.onboarding.investorCardNote}>
        <ImageUploadField
          kind="logo"
          name="logo_url"
          initialUrl={i.logo_url}
          label={d.onboarding.investorLogo}
          hint={d.onboarding.investorLogoHint}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label={d.onboarding.nameOrFund} name="display_name" defaultValue={i.display_name} required maxLength={80} />
          <Select
            label={d.onboarding.investorType}
            name="investor_type"
            defaultValue={i.investor_type ?? ""}
            options={opts(INVESTOR_TYPES, d.catalog.investorTypes)}
            placeholder={d.common.choose}
            required
          />
        </div>
        <TextArea label={d.onboarding.thesis} name="thesis" defaultValue={i.thesis} required maxLength={600} placeholder={d.onboarding.thesisPlaceholder} />
        <ChipGroup label={d.onboarding.industries} name="industries" options={opts(INDUSTRIES, d.catalog.industries)} defaultValues={i.industries} />
        <TextField
          label={d.onboarding.otherIndustries}
          name="industries_other"
          maxLength={130}
          defaultValue={(i.industries ?? []).filter((x) => !isListedIndustry(x)).join(", ")}
          placeholder={d.onboarding.otherIndustriesPlaceholder}
        />
        <ChipGroup label={d.onboarding.stages} name="stages" options={opts(STAGES, d.catalog.stages)} defaultValues={i.stages} />
        <ChipGroup label={d.onboarding.geographies} name="geographies" options={opts(GEOGRAPHIES, d.catalog.geographies)} defaultValues={i.geographies} />
        <TextField
          label={d.onboarding.otherGeographies}
          name="geographies_other"
          maxLength={130}
          defaultValue={(i.geographies ?? []).filter((x) => !isListedGeography(x)).join(", ")}
          placeholder={d.onboarding.otherGeographiesPlaceholder}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          <MoneyField label={d.onboarding.minTicket} name="ticket_min_usd" defaultValue={i.ticket_min_usd} placeholder="25,000" />
          <MoneyField label={d.onboarding.maxTicket} name="ticket_max_usd" defaultValue={i.ticket_max_usd} placeholder="100,000" />
        </div>
        <TextField label={d.onboarding.portfolio} name="portfolio" defaultValue={i.portfolio} maxLength={400} placeholder={d.common.optional} />
      </Section>

      <Section title={d.onboarding.unlockedMatch} note={d.onboarding.onlyMatchedFounders}>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label={d.onboarding.contactEmail} name="contact_email" type="email" defaultValue={p.contact_email ?? email} />
          <TextField label={d.onboarding.linkedin} name="linkedin_url" defaultValue={p.linkedin_url} placeholder="linkedin.com/in/…" />
        </div>
        <TextField label={d.onboarding.website} name="website_url" defaultValue={p.website_url} placeholder={d.common.optional} />
      </Section>
    </ActionForm>
  );
}
