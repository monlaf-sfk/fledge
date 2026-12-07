"use client";

import { startTransition, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Minus, Plus } from "lucide-react";
import { InvestorCardView, StartupCardView } from "@/components/cards";
import { FormAlert } from "@/components/auth-shell";
import { ImageUploadField } from "@/components/image-upload";
import {
  GEOGRAPHIES,
  INDUSTRIES,
  INVESTOR_TYPES,
  OTHER_INDUSTRY,
  STAGES,
  TRACTION_RANGES,
  type InvestorType,
  type Stage,
} from "@/lib/catalog";
import { geographyLabel, industryLabel, investorTypeLabel, stageLabel } from "@/lib/i18n/labels";
import { useI18n } from "@/lib/i18n/client";
import { saveFounder, saveInvestor, trackOnboardingStep, type OnboardingState } from "./actions";

// Draft answers survive a closed tab (per-browser convenience only).
// Quick onboarding: one small decision per screen, taps instead of typing, a live preview of
// the card, and only the fields the fit score needs. Contact details are collected in the
// main flow on the last step so nobody has to come back and fill them in later.

// Quick picks only fill the exact amount fields; users can type any number.
const RAISES = [50_000, 100_000, 300_000, 500_000, 1_000_000];
const TICKETS = [
  { label: "$5–25K", min: 5_000, max: 25_000 },
  { label: "$25–100K", min: 25_000, max: 100_000 },
  { label: "$100–500K", min: 100_000, max: 500_000 },
  { label: "$500K–2M", min: 500_000, max: 2_000_000 },
];

const money = (n: number) => (n >= 1_000_000 ? `$${+(n / 1_000_000).toFixed(1)}M` : `$${Math.round(n / 1000)}K`);

type Founder = {
  name: string;
  pitch: string;
  industry: string; // a listed industry or OTHER_INDUSTRY
  industryOther: string;
  stage: Stage | "";
  traction_range: string;
  team_size: number;
  funding_target_usd: number;
  geography: string; // a listed geography or OTHER_INDUSTRY
  geographyOther: string;
  looking_for: InvestorType[];
  logoUrl: string;
  contactEmail: string;
  linkedinUrl: string;
  deckUrl: string;
};
type Investor = {
  display_name: string;
  investor_type: InvestorType | "";
  industries: string[];
  otherOn: boolean;
  industriesOther: string; // comma separated
  stages: Stage[];
  geographies: string[];
  geoOtherOn: boolean;
  geographiesOther: string; // comma separated
  ticketMin: number;
  ticketMax: number;
  thesis: string;
  logoUrl: string;
  contactEmail: string;
  linkedinUrl: string;
  websiteUrl: string;
};

const EMPTY_FOUNDER: Founder = {
  name: "", pitch: "", industry: "", industryOther: "", stage: "", traction_range: "", team_size: 0,
  funding_target_usd: 0, geography: "", geographyOther: "", looking_for: [], logoUrl: "",
  contactEmail: "", linkedinUrl: "", deckUrl: "",
};
const EMPTY_INVESTOR: Investor = {
  display_name: "", investor_type: "", industries: [], otherOn: false, industriesOther: "", stages: [], geographies: [], geoOtherOn: false, geographiesOther: "", ticketMin: 0, ticketMax: 0, thesis: "", logoUrl: "",
  contactEmail: "", linkedinUrl: "", websiteUrl: "",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const linkOk = (value: string) => !value.trim() || /^(https?:\/\/)?[\w.-]+\.[a-z]{2,}/i.test(value.trim());

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-2xl border-2 px-4 py-3 text-left text-[15px] font-medium transition active:scale-[0.97] ${
        on ? "border-ink bg-ink text-paper shadow-md" : "border-ink/15 bg-white/70 hover:border-ink/50"
      }`}
    >
      {children}
    </button>
  );
}

// Dollar amount field: digits only, shown with thousands separators.
function MoneyInput({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <label className="relative inline-flex items-center">
      <span className="pointer-events-none absolute left-4 text-ink-soft">$</span>
      <input
        inputMode="numeric"
        aria-label={label}
        placeholder={label}
        value={value ? value.toLocaleString("en-US") : ""}
        onChange={(e) => {
          const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 10);
          onChange(digits ? Number(digits) : 0);
        }}
        className="h-12 w-40 rounded-2xl border-2 border-ink/15 bg-white/80 pl-8 pr-3 text-lg font-medium outline-none focus:border-ink"
      />
    </label>
  );
}

// Exact team size: stepper with a number field and quick picks (usability feedback:
// ranges like "4–10" stored a made-up number).
function TeamSize({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { d } = useI18n();
  const set = (n: number) => onChange(Math.max(1, Math.min(500, Math.round(n) || 1)));
  const btn = "grid h-12 w-12 place-items-center rounded-2xl border-2 border-ink/15 bg-white/70 text-xl font-medium transition hover:border-ink disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-label={d.onboarding.wizard.fewerPeople} className={btn} disabled={value <= 1} onClick={() => set((value || 1) - 1)}>
        <Minus className="size-5" aria-hidden />
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={500}
        aria-label={d.onboarding.wizard.teamGroup}
        placeholder="0"
        value={value || ""}
        onChange={(e) => (e.target.value === "" ? onChange(0) : set(Number(e.target.value)))}
        className="h-12 w-20 rounded-2xl border-2 border-ink/15 bg-white/80 text-center text-lg font-medium outline-none focus:border-ink [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" aria-label={d.onboarding.wizard.morePeople} className={btn} disabled={value >= 500} onClick={() => set((value || 0) + 1)}>
        <Plus className="size-5" aria-hidden />
      </button>
      <span className="mx-1 h-6 w-px bg-ink/15" aria-hidden />
      {[1, 2, 3, 5, 10].map((n) => (
        <Chip key={n} on={value === n} onClick={() => set(n)}>
          {n === 1 ? d.onboarding.wizard.solo : n}
        </Chip>
      ))}
    </div>
  );
}

function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3">
      <legend className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">
        {label} {hint && <span className="normal-case tracking-normal text-ink-soft/70">· {hint}</span>}
      </legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

const inputCls =
  "w-full rounded-2xl border-2 border-ink/15 bg-white/80 px-5 py-4 text-lg outline-none transition placeholder:text-ink/30 focus:border-ink focus:bg-white";

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// Draft answers live in React state while the user moves between steps, and are mirrored to
// localStorage per account so a reload or a closed tab keeps them. Nothing is written until
// the saved draft has been read back, so the empty initial state can never overwrite it.
function useDraft<T>(key: string, empty: T) {
  const [value, setValue] = useState<T>(empty);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setValue((cur) => ({ ...empty, ...JSON.parse(raw), ...changed(cur, empty) }));
    } catch {
      // storage blocked: keep what is in memory
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore
    }
  }, [key, value, ready]);
  return [value, setValue] as const;
}

// Fields the user already changed before the saved draft loaded win over the saved draft.
function changed<T>(cur: T, empty: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(cur as object) as (keyof T)[]) {
    if (JSON.stringify(cur[k]) !== JSON.stringify(empty[k])) out[k] = cur[k];
  }
  return out;
}

export function OnboardingWizard({
  role,
  firstName,
  userId,
  email,
}: {
  role: "founder" | "investor";
  firstName: string;
  userId: string;
  email: string;
}) {
  const { d } = useI18n();
  const founder = role === "founder";
  const founderDefaults = useMemo(() => ({ ...EMPTY_FOUNDER, contactEmail: email }), [email]);
  const investorDefaults = useMemo(() => ({ ...EMPTY_INVESTOR, contactEmail: email }), [email]);
  const [f, setF] = useDraft<Founder>(`fledge_onb_founder_${userId}`, founderDefaults);
  const [inv, setInv] = useDraft<Investor>(`fledge_onb_investor_${userId}`, investorDefaults);
  const [step, setStepRaw] = useState(0);
  // Auto-advance after a single-choice tap is delayed for feedback; any manual Back/Next
  // cancels it, so a late timer can never jump the user to another step.
  const advance = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setStep = (n: number) => {
    if (advance.current) clearTimeout(advance.current);
    advance.current = null;
    setStepRaw(n);
  };
  useEffect(() => () => {
    if (advance.current) clearTimeout(advance.current);
  }, []);
  const [state, dispatch, pending] = useActionState<OnboardingState, FormData>(founder ? saveFounder : saveInvestor, {});
  const total = 5;

  useEffect(() => {
    void trackOnboardingStep(step + 1, total);
  }, [step]);

  const allInvestorIndustries = [
    ...inv.industries,
    ...(inv.otherOn ? inv.industriesOther.split(",").map((t) => t.trim()).filter((t) => t.length >= 2) : []),
  ];

  const allInvestorGeos = [
    ...inv.geographies,
    ...(inv.geoOtherOn ? inv.geographiesOther.split(",").map((t) => t.trim()).filter((t) => t.length >= 2) : []),
  ];

  // Thesis is optional: if left empty we write one from the choices.
  const autoThesis = useMemo(() => {
    const type = inv.investor_type ? investorTypeLabel(d, inv.investor_type) : d.onboarding.wizard.autoInvestor;
    const inds = allInvestorIndustries.slice(0, 3).join(", ") || d.onboarding.wizard.autoStartups;
    const st = inv.stages.map((s) => stageLabel(d, s)).join("–");
    const geo = allInvestorGeos.slice(0, 2).join(", ");
    return `${type} investing in ${inds}${st ? ` at ${st}` : ""}${geo ? ` in ${geo}` : ""}.`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inv]);

  const steps = founder
    ? [
        { title: d.onboarding.wizard.stepFounder0, ok: f.name.trim().length >= 2 && f.pitch.trim().length >= 10 },
        { title: d.onboarding.wizard.stepFounder1, ok: f.industry === OTHER_INDUSTRY ? f.industryOther.trim().length >= 2 : Boolean(f.industry) },
        { title: d.onboarding.wizard.stepFounder2, ok: Boolean(f.stage && f.traction_range && f.team_size >= 1 && f.team_size <= 500) },
        { title: d.onboarding.wizard.stepFounder3, ok: f.funding_target_usd > 0 && (f.geography === OTHER_INDUSTRY ? f.geographyOther.trim().length >= 2 : Boolean(f.geography)) },
        { title: d.onboarding.wizard.stepFounder4, ok: (!f.contactEmail.trim() || EMAIL_RE.test(f.contactEmail.trim())) && linkOk(f.linkedinUrl) && linkOk(f.deckUrl) },
      ]
    : [
        { title: d.onboarding.wizard.stepInvestor0, ok: inv.display_name.trim().length >= 2 && Boolean(inv.investor_type) },
        { title: d.onboarding.wizard.stepInvestor1, ok: inv.industries.length > 0 || (inv.otherOn && inv.industriesOther.trim().length >= 2) },
        { title: d.onboarding.wizard.stepInvestor2, ok: inv.stages.length > 0 && (inv.geographies.length > 0 || (inv.geoOtherOn && inv.geographiesOther.trim().length >= 2)) },
        { title: d.onboarding.wizard.stepInvestor3, ok: inv.ticketMin > 0 && inv.ticketMax >= inv.ticketMin },
        { title: d.onboarding.wizard.stepInvestor4, ok: (!inv.contactEmail.trim() || EMAIL_RE.test(inv.contactEmail.trim())) && linkOk(inv.linkedinUrl) && linkOk(inv.websiteUrl) },
      ];
  const current = steps[step];

  const submit = () => {
    const data = new FormData();
    if (founder) {
      data.set("name", f.name.trim());
      data.set("pitch", f.pitch.trim());
      data.set("industry", f.industry);
      if (f.industry === OTHER_INDUSTRY) data.set("industry_other", f.industryOther.trim());
      data.set("stage", f.stage);
      data.set("traction_range", f.traction_range);
      data.set("team_size", String(f.team_size));
      data.set("funding_target_usd", String(f.funding_target_usd));
      data.set("geography", f.geography);
      if (f.geography === OTHER_INDUSTRY) data.set("geography_other", f.geographyOther.trim());
      f.looking_for.forEach((t) => data.append("looking_for", t));
      data.set("logo_url", f.logoUrl);
      data.set("contact_email", f.contactEmail.trim());
      data.set("linkedin_url", f.linkedinUrl.trim());
      data.set("deck_url", f.deckUrl.trim());
    } else {
      data.set("display_name", inv.display_name.trim());
      data.set("investor_type", inv.investor_type);
      inv.industries.forEach((x) => data.append("industries", x));
      if (inv.otherOn) data.set("industries_other", inv.industriesOther);
      inv.stages.forEach((x) => data.append("stages", x));
      inv.geographies.forEach((x) => data.append("geographies", x));
      if (inv.geoOtherOn) data.set("geographies_other", inv.geographiesOther);
      data.set("ticket_min_usd", String(inv.ticketMin));
      data.set("ticket_max_usd", String(inv.ticketMax));
      data.set("thesis", inv.thesis.trim().length >= 10 ? inv.thesis.trim() : autoThesis);
      data.set("logo_url", inv.logoUrl);
      data.set("contact_email", inv.contactEmail.trim());
      data.set("linkedin_url", inv.linkedinUrl.trim());
      data.set("website_url", inv.websiteUrl.trim());
    }
    startTransition(() => dispatch(data));
  };

  const next = () => {
    if (!current.ok || pending) return;
    if (step < total - 1) setStep(step + 1);
    else submit();
  };

  const preview = founder ? (
    <StartupCardView
      s={{
        id: "preview", owner_id: null, is_demo: false, problem: "",
        name: f.name || d.onboarding.wizard.previewStartup,
        pitch: f.pitch || d.onboarding.wizard.previewPitch,
        industry: (f.industry === OTHER_INDUSTRY ? f.industryOther.trim() : f.industry) || "—",
        stage: (f.stage || "seed") as Stage,
        geography: (f.geography === OTHER_INDUSTRY ? f.geographyOther.trim() : f.geography) || "—",
        traction_range: f.traction_range || "—",
        funding_target_usd: f.funding_target_usd || 0,
        team_size: f.team_size,
        looking_for: f.looking_for,
        logo_url: f.logoUrl,
      }}
    />
  ) : (
    <InvestorCardView
      i={{
        id: "preview", owner_id: null, is_demo: false, portfolio: "",
        display_name: inv.display_name || d.onboarding.wizard.previewName,
        investor_type: (inv.investor_type || "angel") as InvestorType,
        thesis: inv.thesis.trim().length >= 10 ? inv.thesis : autoThesis,
        industries: allInvestorIndustries.length ? allInvestorIndustries : ["—"],
        stages: inv.stages.length ? inv.stages : (["seed"] as Stage[]),
        geographies: allInvestorGeos.length ? allInvestorGeos : ["—"],
        ticket_min_usd: inv.ticketMin,
        ticket_max_usd: Math.max(inv.ticketMin, inv.ticketMax),
        logo_url: inv.logoUrl,
      }}
    />
  );

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
      <div
        onKeyDown={(e) => {
          if (e.key === "Enter" && !(e.target instanceof HTMLTextAreaElement)) {
            e.preventDefault();
            next();
          }
        }}
      >
        {/* progress */}
        <div className="flex items-center gap-3">
          <div className="flex flex-1 gap-1.5" aria-hidden>
            {steps.map((s, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= step ? "bg-signal" : "bg-paper-deep"}`} />
            ))}
          </div>
          <span className="font-mono text-xs text-ink-soft">
            {step + 1} / {total}
          </span>
        </div>

        <p className="mt-8 font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">
          {step === 0 ? d.onboarding.wizard.hi.replace("{name}", firstName) : founder ? d.onboarding.wizard.startupCard : d.onboarding.wizard.investorCard}
        </p>
        <h1 key={current.title} className="rise mt-3 font-display text-[clamp(2.2rem,5vw,3.6rem)] leading-[0.95] tracking-tight">
          {current.title}
        </h1>

        <div key={step} className="rise mt-8 space-y-7">
          {founder && step === 0 && (
            <>
              <ImageUploadField
                kind="logo"
                initialUrl={f.logoUrl}
                onChange={(url) => setF((p) => ({ ...p, logoUrl: url }))}
                label={d.onboarding.startupLogo}
                hint={d.onboarding.startupLogoHint}
              />
              <input autoFocus className={inputCls} placeholder={d.onboarding.wizard.namePlaceholder} value={f.name} maxLength={80} onChange={(e) => setF((p) => ({ ...p, name: e.target.value }))} />
              <div>
                <input
                  className={inputCls}
                  placeholder={d.onboarding.wizard.pitchPlaceholder}
                  value={f.pitch}
                  maxLength={140}
                  onChange={(e) => setF((p) => ({ ...p, pitch: e.target.value }))}
                />
                <p className="mt-2 flex justify-between text-xs text-ink-soft">
                  <span>{d.onboarding.wizard.pitchExample}</span>
                  <span className={f.pitch.length > 0 && f.pitch.length < 10 ? "text-signal" : ""}>{f.pitch.length}/140</span>
                </p>
              </div>
            </>
          )}
          {founder && step === 1 && (
            <>
              <Group label={d.onboarding.wizard.industry}>
                {INDUSTRIES.map((x) => (
                  <Chip key={x} on={f.industry === x} onClick={() => { setF((p) => ({ ...p, industry: x })); if (advance.current) clearTimeout(advance.current); advance.current = setTimeout(() => { advance.current = null; setStepRaw((cur) => (cur === 1 ? 2 : cur)); }, 220); }}>{industryLabel(d, x)}</Chip>
                ))}
                <Chip on={f.industry === OTHER_INDUSTRY} onClick={() => setF((p) => ({ ...p, industry: OTHER_INDUSTRY }))}>{d.common.other}</Chip>
              </Group>
              {f.industry === OTHER_INDUSTRY && (
                <div className="rise">
                  <input
                    autoFocus
                    className={inputCls}
                    placeholder={d.onboarding.industryPlaceholder}
                    value={f.industryOther}
                    maxLength={40}
                    onChange={(e) => setF((p) => ({ ...p, industryOther: e.target.value }))}
                  />
                  <p className="mt-2 text-xs text-ink-soft">{d.onboarding.wizard.otherHint}</p>
                </div>
              )}
            </>
          )}
          {founder && step === 2 && (
            <>
              <Group label={d.onboarding.wizard.stageGroup}>
                {STAGES.map((x) => <Chip key={x} on={f.stage === x} onClick={() => setF((p) => ({ ...p, stage: x }))}>{stageLabel(d, x)}</Chip>)}
              </Group>
              <Group label={d.onboarding.wizard.tractionGroup}>
                {TRACTION_RANGES.map((x) => <Chip key={x} on={f.traction_range === x} onClick={() => setF((p) => ({ ...p, traction_range: x }))}>{d.catalog.traction[x] ?? x}</Chip>)}
              </Group>
              <Group label={d.onboarding.wizard.teamGroup} hint={d.onboarding.wizard.teamHint}>
                <TeamSize value={f.team_size} onChange={(n) => setF((p) => ({ ...p, team_size: n }))} />
              </Group>
            </>
          )}
          {founder && step === 3 && (
            <>
              <Group label={d.onboarding.wizard.raising} hint={d.onboarding.wizard.raisingHint}>
                <MoneyInput value={f.funding_target_usd} onChange={(n) => setF((p) => ({ ...p, funding_target_usd: n }))} label={d.onboarding.wizard.roundSize} />
                {RAISES.map((n) => <Chip key={n} on={f.funding_target_usd === n} onClick={() => setF((p) => ({ ...p, funding_target_usd: n }))}>{money(n)}</Chip>)}
              </Group>
              <Group label={d.onboarding.wizard.basedIn}>
                {GEOGRAPHIES.map((x) => <Chip key={x} on={f.geography === x} onClick={() => setF((p) => ({ ...p, geography: x }))}>{geographyLabel(d, x)}</Chip>)}
                <Chip on={f.geography === OTHER_INDUSTRY} onClick={() => setF((p) => ({ ...p, geography: OTHER_INDUSTRY }))}>{d.common.other}</Chip>
              </Group>
              {f.geography === OTHER_INDUSTRY && (
                <input
                  autoFocus
                  className={`${inputCls} rise`}
                  placeholder={d.onboarding.wizard.geographyPlaceholder}
                  value={f.geographyOther}
                  maxLength={40}
                  onChange={(e) => setF((p) => ({ ...p, geographyOther: e.target.value }))}
                />
              )}
              <Group label={d.onboarding.wizard.lookingFor} hint={d.onboarding.wizard.lookingHint}>
                {INVESTOR_TYPES.map((x) => <Chip key={x} on={f.looking_for.includes(x)} onClick={() => setF((p) => ({ ...p, looking_for: toggle(p.looking_for, x) }))}>{investorTypeLabel(d, x)}</Chip>)}
              </Group>
            </>
          )}
          {founder && step === 4 && (
            <>
              <p className="max-w-xl text-sm text-ink-soft">{d.onboarding.wizard.contactHint}</p>
              <label className="block space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.contactEmail}</span>
                <input className={inputCls} type="email" autoComplete="email" placeholder="you@startup.kz" value={f.contactEmail} maxLength={200} onChange={(e) => setF((p) => ({ ...p, contactEmail: e.target.value }))} />
              </label>
              <label className="block space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.linkedin}</span>
                <input className={inputCls} placeholder="linkedin.com/in/…" value={f.linkedinUrl} maxLength={300} onChange={(e) => setF((p) => ({ ...p, linkedinUrl: e.target.value }))} />
              </label>
              <label className="block space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.deck}</span>
                <input className={inputCls} placeholder={d.onboarding.deckPlaceholder} value={f.deckUrl} maxLength={300} onChange={(e) => setF((p) => ({ ...p, deckUrl: e.target.value }))} />
              </label>
            </>
          )}

          {!founder && step === 0 && (
            <>
              <ImageUploadField
                kind="logo"
                initialUrl={inv.logoUrl}
                onChange={(url) => setInv((p) => ({ ...p, logoUrl: url }))}
                label={d.onboarding.investorLogo}
                hint={d.onboarding.investorLogoHint}
              />
              <input autoFocus className={inputCls} placeholder={d.onboarding.wizard.nameFundPlaceholder} value={inv.display_name} maxLength={80} onChange={(e) => setInv((p) => ({ ...p, display_name: e.target.value }))} />
              <Group label={d.onboarding.wizard.youAre}>
                {INVESTOR_TYPES.map((x) => <Chip key={x} on={inv.investor_type === x} onClick={() => setInv((p) => ({ ...p, investor_type: x }))}>{investorTypeLabel(d, x)}</Chip>)}
              </Group>
            </>
          )}
          {!founder && step === 1 && (
            <>
              <Group label={d.onboarding.wizard.industries} hint={d.onboarding.wizard.industriesHint}>
                {INDUSTRIES.map((x) => <Chip key={x} on={inv.industries.includes(x)} onClick={() => setInv((p) => ({ ...p, industries: toggle(p.industries, x) }))}>{industryLabel(d, x)}</Chip>)}
                <Chip on={inv.otherOn} onClick={() => setInv((p) => ({ ...p, otherOn: !p.otherOn }))}>{d.common.other}</Chip>
              </Group>
              {inv.otherOn && (
                <div className="rise">
                  <input
                    autoFocus
                    className={inputCls}
                    placeholder={d.onboarding.wizard.industriesOtherPlaceholder}
                    value={inv.industriesOther}
                    maxLength={130}
                    onChange={(e) => setInv((p) => ({ ...p, industriesOther: e.target.value }))}
                  />
                </div>
              )}
            </>
          )}
          {!founder && step === 2 && (
            <>
              <Group label={d.onboarding.wizard.stages}>
                {STAGES.map((x) => <Chip key={x} on={inv.stages.includes(x)} onClick={() => setInv((p) => ({ ...p, stages: toggle(p.stages, x) }))}>{stageLabel(d, x)}</Chip>)}
              </Group>
              <Group label={d.onboarding.wizard.geographies}>
                {GEOGRAPHIES.map((x) => <Chip key={x} on={inv.geographies.includes(x)} onClick={() => setInv((p) => ({ ...p, geographies: toggle(p.geographies, x) }))}>{geographyLabel(d, x)}</Chip>)}
                <Chip on={inv.geoOtherOn} onClick={() => setInv((p) => ({ ...p, geoOtherOn: !p.geoOtherOn }))}>{d.common.other}</Chip>
              </Group>
              {inv.geoOtherOn && (
                <input
                  autoFocus
                  className={`${inputCls} rise`}
                  placeholder={d.onboarding.wizard.geosOtherPlaceholder}
                  value={inv.geographiesOther}
                  maxLength={130}
                  onChange={(e) => setInv((p) => ({ ...p, geographiesOther: e.target.value }))}
                />
              )}
            </>
          )}
          {!founder && step === 3 && (
            <>
              <Group label={d.onboarding.wizard.chequeSize} hint={d.onboarding.wizard.chequeHint}>
                <span className="flex items-center gap-2">
                  <MoneyInput value={inv.ticketMin} onChange={(n) => setInv((p) => ({ ...p, ticketMin: n }))} label={d.onboarding.wizard.from} />
                  <span className="text-ink-soft">–</span>
                  <MoneyInput value={inv.ticketMax} onChange={(n) => setInv((p) => ({ ...p, ticketMax: n }))} label={d.onboarding.wizard.to} />
                </span>
                {TICKETS.map((x) => (
                  <Chip key={x.label} on={inv.ticketMin === x.min && inv.ticketMax === x.max} onClick={() => setInv((p) => ({ ...p, ticketMin: x.min, ticketMax: x.max }))}>
                    {x.label}
                  </Chip>
                ))}
              </Group>
              {inv.ticketMin > 0 && inv.ticketMax > 0 && inv.ticketMax < inv.ticketMin && (
                <p role="alert" className="text-sm text-[#a8320a]">{d.onboarding.wizard.toAtLeastFrom}</p>
              )}
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.wizard.thesisOptional}</p>
                <textarea
                  className={`${inputCls} mt-3 resize-none text-base`}
                  rows={3}
                  maxLength={600}
                  placeholder={autoThesis}
                  value={inv.thesis}
                  onChange={(e) => setInv((p) => ({ ...p, thesis: e.target.value }))}
                />
                <p className="mt-2 text-xs text-ink-soft">{d.onboarding.wizard.thesisHint}</p>
              </div>
            </>
          )}
          {!founder && step === 4 && (
            <>
              <p className="max-w-xl text-sm text-ink-soft">{d.onboarding.wizard.contactHint}</p>
              <label className="block space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.contactEmail}</span>
                <input className={inputCls} type="email" autoComplete="email" placeholder="you@fund.vc" value={inv.contactEmail} maxLength={200} onChange={(e) => setInv((p) => ({ ...p, contactEmail: e.target.value }))} />
              </label>
              <label className="block space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.linkedin}</span>
                <input className={inputCls} placeholder="linkedin.com/in/…" value={inv.linkedinUrl} maxLength={300} onChange={(e) => setInv((p) => ({ ...p, linkedinUrl: e.target.value }))} />
              </label>
              <label className="block space-y-2">
                <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.onboarding.website}</span>
                <input className={inputCls} placeholder="yourfund.com" value={inv.websiteUrl} maxLength={300} onChange={(e) => setInv((p) => ({ ...p, websiteUrl: e.target.value }))} />
              </label>
            </>
          )}
        </div>

        <div className="mt-10 space-y-3">
          <FormAlert error={state.error} />
          <div className="flex items-center gap-3">
            {step > 0 && (
              <button type="button" onClick={() => setStep(step - 1)} className="inline-flex items-center gap-2 rounded-2xl border-2 border-ink/15 px-5 py-4 font-medium hover:border-ink">
                <ArrowLeft className="size-4" aria-hidden /> {d.common.back}
              </button>
            )}
            <button
              type="button"
              onClick={next}
              disabled={!current.ok || pending}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-signal px-6 py-4 text-lg font-medium text-white shadow-lg shadow-signal/25 transition hover:bg-ink disabled:bg-ink/20 disabled:shadow-none"
            >
              {pending ? (
                d.common.saving
              ) : (
                <>
                  {step < total - 1 ? d.common.continue : founder ? d.onboarding.wizard.seeInvestors : d.onboarding.wizard.seeStartups}
                  <ArrowRight className="size-5" aria-hidden />
                </>
              )}
            </button>
          </div>
          <p className="text-center text-xs text-ink-soft">
            {d.onboarding.wizard.enterToContinue}
          </p>
        </div>
      </div>

      <aside className="lg:sticky lg:top-28 lg:self-start">
        <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">
          {founder ? d.onboarding.wizard.previewInvestors : d.onboarding.wizard.previewFounders}
        </p>
        <div className="transition-all duration-300">{preview}</div>
      </aside>
    </div>
  );
}
