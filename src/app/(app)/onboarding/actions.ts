"use server";

import { redirect } from "next/navigation";
import {
  cleanGeography,
  cleanIndustry,
  GEOGRAPHIES,
  INDUSTRIES,
  OTHER_INDUSTRY,
  INVESTOR_TYPES,
  STAGES,
  TRACTION_RANGES,
} from "@/lib/catalog";
import { requireSession } from "@/lib/session";
import { track } from "@/lib/track";
import { getDictionary } from "@/lib/i18n/server";

export type OnboardingState = { error?: string };

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => Number.parseInt(str(f, k).replace(/[\s,]/g, ""), 10);
const oneOf = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v);
const manyOf = <T extends string>(list: readonly T[], f: FormData, k: string) =>
  f.getAll(k).map(String).filter((v): v is T => oneOf(list, v));

// Listed values plus up to 3 typed ones ("Other", comma separated), no duplicates.
function mergeTyped(listed: string[], typed: string, clean: (raw: string) => string | null) {
  const extra = typed
    .split(",")
    .map((t) => clean(t))
    .filter((t): t is string => Boolean(t))
    .slice(0, 3);
  const seen = new Set<string>();
  return [...listed, ...extra].filter((i) => {
    const k = i.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function cleanUrl(v: string) {
  if (!v) return "";
  try {
    const u = new URL(v.startsWith("http") ? v : `https://${v}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export async function saveFounder(_prev: OnboardingState, f: FormData): Promise<OnboardingState> {
  const { supabase, userId, role, ownCardId, fullName, email } = await requireSession();
  const { d } = await getDictionary();
  if (role !== "founder") return { error: d.onboarding.errors.founderOnly };

  const card = {
    owner_id: userId,
    name: str(f, "name"),
    pitch: str(f, "pitch"),
    problem: str(f, "problem"),
    industry: str(f, "industry"),
    stage: str(f, "stage"),
    geography: str(f, "geography"),
    traction_range: str(f, "traction_range"),
    funding_target_usd: int(f, "funding_target_usd"),
    team_size: int(f, "team_size"),
    // Not chosen in the quick wizard = open to every investor type.
    looking_for: manyOf(INVESTOR_TYPES, f, "looking_for").length ? manyOf(INVESTOR_TYPES, f, "looking_for") : [...INVESTOR_TYPES],
    updated_at: new Date().toISOString(),
  };

  if (card.name.length < 2) return { error: d.onboarding.errors.enterStartupName };
  if (card.pitch.length < 10 || card.pitch.length > 140) return { error: d.onboarding.errors.pitchLength };
  if (card.problem.length > 600) return { error: d.onboarding.errors.problemLength };
  if (card.industry === OTHER_INDUSTRY) {
    const typed = cleanIndustry(str(f, "industry_other"));
    if (!typed) return { error: d.onboarding.errors.typeIndustry };
    card.industry = typed;
  } else if (!oneOf(INDUSTRIES, card.industry)) {
    return { error: d.onboarding.errors.chooseIndustry };
  }
  if (!oneOf(STAGES, card.stage)) return { error: d.onboarding.errors.chooseStage };
  if (card.geography === OTHER_INDUSTRY) {
    const typed = cleanGeography(str(f, "geography_other"));
    if (!typed) return { error: d.onboarding.errors.typeGeography };
    card.geography = typed;
  } else if (!oneOf(GEOGRAPHIES, card.geography)) {
    return { error: d.onboarding.errors.chooseGeography };
  }
  if (!oneOf(TRACTION_RANGES, card.traction_range)) return { error: d.onboarding.errors.chooseTraction };
  if (!(card.funding_target_usd > 0)) return { error: d.onboarding.errors.fundingTarget };
  if (!(card.team_size >= 1 && card.team_size <= 500)) return { error: d.onboarding.errors.teamSize };
  if (!card.looking_for.length) return { error: d.onboarding.errors.chooseInvestorTypeLooking };

  const linkedin = cleanUrl(str(f, "linkedin_url"));
  const deck = cleanUrl(str(f, "deck_url"));
  if (linkedin === null || deck === null) return { error: d.onboarding.errors.invalidLinks };

  const { data: saved, error } = await supabase
    .from("startups")
    .upsert(card, { onConflict: "owner_id" })
    .select("id")
    .single();
  if (error || !saved) return { error: error?.message ?? d.onboarding.errors.saveStartupFailed };

  const { error: privErr } = await supabase.from("startup_private").upsert({
    startup_id: saved.id,
    founder_name: fullName,
    founder_bio: str(f, "founder_bio").slice(0, 600),
    linkedin_url: linkedin,
    contact_email: (str(f, "contact_email") || email).slice(0, 200),
    deck_url: deck,
    detailed_metrics: str(f, "detailed_metrics").slice(0, 600),
  });
  if (privErr) return { error: privErr.message };

  if (!ownCardId) {
    await track(supabase, userId, "profile_completed", {
      role,
      custom_industry: !(INDUSTRIES as readonly string[]).includes(card.industry),
      industry: card.industry,
    });
  }
  redirect(ownCardId ? "/account?saved=1" : "/discover");
}

export async function saveInvestor(_prev: OnboardingState, f: FormData): Promise<OnboardingState> {
  const { supabase, userId, role, ownCardId, email } = await requireSession();
  const { d } = await getDictionary();
  if (role !== "investor") return { error: d.onboarding.errors.investorOnly };

  const card = {
    owner_id: userId,
    display_name: str(f, "display_name"),
    investor_type: str(f, "investor_type"),
    thesis: str(f, "thesis"),
    industries: mergeTyped(manyOf(INDUSTRIES, f, "industries"), str(f, "industries_other"), cleanIndustry),
    stages: manyOf(STAGES, f, "stages"),
    geographies: mergeTyped(manyOf(GEOGRAPHIES, f, "geographies"), str(f, "geographies_other"), cleanGeography),
    ticket_min_usd: int(f, "ticket_min_usd"),
    ticket_max_usd: int(f, "ticket_max_usd"),
    portfolio: str(f, "portfolio"),
    updated_at: new Date().toISOString(),
  };

  if (card.display_name.length < 2) return { error: d.onboarding.errors.enterNameFund };
  if (!oneOf(INVESTOR_TYPES, card.investor_type)) return { error: d.onboarding.errors.chooseInvestorType };
  if (card.thesis.length < 10 || card.thesis.length > 600) return { error: d.onboarding.errors.thesisLength };
  if (!card.industries.length) return { error: d.onboarding.errors.chooseIndustryOne };
  if (!card.stages.length) return { error: d.onboarding.errors.chooseStageOne };
  if (!card.geographies.length) return { error: d.onboarding.errors.chooseGeographyOne };
  if (!(card.ticket_min_usd > 0)) return { error: d.onboarding.errors.minTicket };
  if (!(card.ticket_max_usd >= card.ticket_min_usd)) return { error: d.onboarding.errors.maxTicket };
  if (card.portfolio.length > 400) return { error: d.onboarding.errors.portfolioLength };

  const linkedin = cleanUrl(str(f, "linkedin_url"));
  const website = cleanUrl(str(f, "website_url"));
  if (linkedin === null || website === null) return { error: d.onboarding.errors.invalidLinksInvestor };

  const { data: saved, error } = await supabase
    .from("investor_profiles")
    .upsert(card, { onConflict: "owner_id" })
    .select("id")
    .single();
  if (error || !saved) return { error: error?.message ?? d.onboarding.errors.saveProfileFailed };

  const { error: privErr } = await supabase.from("investor_private").upsert({
    investor_id: saved.id,
    contact_email: (str(f, "contact_email") || email).slice(0, 200),
    linkedin_url: linkedin,
    website_url: website,
  });
  if (privErr) return { error: privErr.message };

  if (!ownCardId) {
    const custom = card.industries.filter((i) => !(INDUSTRIES as readonly string[]).includes(i));
    await track(supabase, userId, "profile_completed", { role, custom_industry: custom.length > 0, custom_industries: custom });
  }
  redirect(ownCardId ? "/account?saved=1" : "/discover");
}

// Funnel inside onboarding: which wizard step people reach. Fire-and-forget from the client.
export async function trackOnboardingStep(step: number, total: number) {
  const { supabase, userId, role, ownCardId } = await requireSession();
  if (ownCardId) return;
  await track(supabase, userId, "onboarding_step", {
    role,
    step: Math.max(1, Math.min(10, Math.round(step) || 1)),
    total: Math.max(1, Math.min(10, Math.round(total) || 1)),
  });
}
