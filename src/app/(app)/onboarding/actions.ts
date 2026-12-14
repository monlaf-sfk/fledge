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
import { productEvent, track } from "@/lib/track";
import { getDictionary } from "@/lib/i18n/server";

export type OnboardingState = { error?: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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

// Logos are uploaded to the user's own folder first, then saved with the card.
function cleanImageUrl(v: string, userId: string) {
  if (!v) return "";
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.pathname.includes(`/storage/v1/object/public/profile-images/${userId}/`)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

const IMAGE_BUCKET = "profile-images";
const imageMarker = (userId: string) => `/storage/v1/object/public/${IMAGE_BUCKET}/${userId}/`;

// After a card save, drop logo files the card no longer points at. Uploads made in the
// browser stay on disk until save, so abandoning the form never breaks the current logo.
async function cleanupLogoFiles(
  supabase: Awaited<ReturnType<typeof requireSession>>["supabase"],
  userId: string,
  keepUrl: string,
) {
  const marker = imageMarker(userId);
  const keep = keepUrl.includes(marker)
    ? decodeURIComponent((keepUrl.split(marker)[1] ?? "").split("?")[0] ?? "")
    : "";
  const { data: files } = await supabase.storage.from(IMAGE_BUCKET).list(userId);
  const stale = (files ?? [])
    .filter((file) => file.name.startsWith("logo-") && file.name !== keep)
    .map((file) => `${userId}/${file.name}`);
  if (stale.length) await supabase.storage.from(IMAGE_BUCKET).remove(stale);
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
    logo_url: "",
    updated_at: new Date().toISOString(),
  };

  const logo = cleanImageUrl(str(f, "logo_url"), userId);
  if (logo === null) return { error: d.onboarding.errors.invalidLogo };
  card.logo_url = logo;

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

  const contactEmail = (str(f, "contact_email") || email).slice(0, 200);
  if (!EMAIL_RE.test(contactEmail)) return { error: d.onboarding.errors.invalidContactEmail };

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
    contact_email: contactEmail,
    deck_url: deck,
    detailed_metrics: str(f, "detailed_metrics").slice(0, 600),
  });
  if (privErr) return { error: privErr.message };

  await cleanupLogoFiles(supabase, userId, card.logo_url);

  if (!ownCardId) {
    await track(supabase, userId, "profile_completed", {
      role,
      custom_industry: !(INDUSTRIES as readonly string[]).includes(card.industry),
      industry: card.industry,
    });
    await registrationCompleted(supabase, userId, role);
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
    logo_url: "",
    updated_at: new Date().toISOString(),
  };

  const logo = cleanImageUrl(str(f, "logo_url"), userId);
  if (logo === null) return { error: d.onboarding.errors.invalidLogo };
  card.logo_url = logo;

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

  const contactEmail = (str(f, "contact_email") || email).slice(0, 200);
  if (!EMAIL_RE.test(contactEmail)) return { error: d.onboarding.errors.invalidContactEmail };

  const { data: saved, error } = await supabase
    .from("investor_profiles")
    .upsert(card, { onConflict: "owner_id" })
    .select("id")
    .single();
  if (error || !saved) return { error: error?.message ?? d.onboarding.errors.saveProfileFailed };

  const { error: privErr } = await supabase.from("investor_private").upsert({
    investor_id: saved.id,
    contact_email: contactEmail,
    linkedin_url: linkedin,
    website_url: website,
  });
  if (privErr) return { error: privErr.message };

  await cleanupLogoFiles(supabase, userId, card.logo_url);

  if (!ownCardId) {
    const custom = card.industries.filter((i) => !(INDUSTRIES as readonly string[]).includes(i));
    await track(supabase, userId, "profile_completed", { role, custom_industry: custom.length > 0, custom_industries: custom });
    await registrationCompleted(supabase, userId, role);
  }
  redirect(ownCardId ? "/account?saved=1" : "/discover");
}

// Registration = the user finished onboarding and became a Founder or Investor in the feed.
// Fired once, on the first successful save; registration_date is set once on the person.
async function registrationCompleted(
  supabase: Awaited<ReturnType<typeof requireSession>>["supabase"],
  userId: string,
  role: string,
) {
  // Let productEvent read the profile's real created_at; this must be stable set_once data,
  // not the timestamp of the onboarding request that happened to fire the event.
  await productEvent(supabase, userId, "registration_completed", { user_role: role });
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
