// Transparent rule-based fit score (0–100), as defined for the MVP:
// industry 35 · stage 30 · geography 20 · ticket size 15. Same formula for both sides.
import type { InvestorCard, StartupCard } from "./catalog";
import type { Dictionary } from "./i18n/dictionaries";
import { geographyLabel, industryLabel } from "./i18n/labels";

const REGION_MEMBERS: Record<string, string[]> = {
  "Central Asia": ["Kazakhstan", "Uzbekistan", "Kyrgyzstan"],
  CIS: ["Kazakhstan", "Uzbekistan", "Kyrgyzstan", "Central Asia"],
};

function geoCovers(investorGeo: string, startupGeo: string) {
  return (
    investorGeo.toLowerCase() === startupGeo.toLowerCase() ||
    investorGeo === "Global" ||
    (REGION_MEMBERS[investorGeo]?.includes(startupGeo) ?? false)
  );
}

export type Fit = { score: number; reasons: string[] };

export function fitScore(startup: StartupCard, investor: InvestorCard, d: Dictionary): Fit {
  let score = 0;
  const reasons: string[] = [];

  // Case-insensitive so typed ("Other") industries match too, e.g. "Gaming" ↔ "gaming".
  const industry = startup.industry.toLowerCase();
  if (investor.industries.some((i) => i.toLowerCase() === industry)) {
    score += 35;
    reasons.push(d.scoring.investsIn.replace("{industry}", industryLabel(d, startup.industry)));
  }
  if (investor.stages.includes(startup.stage)) {
    score += 30;
    reasons.push(d.scoring.stageMatch);
  }
  if (investor.geographies.some((g) => geoCovers(g, startup.geography))) {
    score += 20;
    reasons.push(d.scoring.covers.replace("{geo}", geographyLabel(d, startup.geography)));
  } else if (investor.geographies.some((g) => REGION_MEMBERS[startup.geography]?.includes(g))) {
    score += 10;
    reasons.push(d.scoring.partialGeo);
  }
  // A ticket fits when the smallest cheque is not above the whole raise.
  if (investor.ticket_min_usd <= startup.funding_target_usd) {
    score += 15;
    reasons.push(d.scoring.ticketFits);
  }

  return { score, reasons };
}

// Founder ↔ founder networking fit: same industry, stage and geography are the signals
// that make collaboration, co-founding or experience exchange most useful.
export function founderFit(a: StartupCard, b: StartupCard, d: Dictionary): Fit {
  let score = 0;
  const reasons: string[] = [];

  if (a.industry.toLowerCase() === b.industry.toLowerCase()) {
    score += 35;
    reasons.push(d.scoring.sharedIndustry.replace("{industry}", industryLabel(d, a.industry)));
  }
  if (a.stage === b.stage) {
    score += 30;
    reasons.push(d.scoring.sameStage);
  }
  if (a.geography.toLowerCase() === b.geography.toLowerCase()) {
    score += 20;
    reasons.push(d.scoring.sharedGeography.replace("{geo}", geographyLabel(d, a.geography)));
  }

  return { score, reasons };
}

// Investor ↔ investor networking fit: overlapping sectors, stages, geographies and
// cheque ranges indicate a useful peer for deal flow and experience exchange.
export function investorFit(a: InvestorCard, b: InvestorCard, d: Dictionary): Fit {
  let score = 0;
  const reasons: string[] = [];

  if (a.industries.some((x) => b.industries.some((y) => x.toLowerCase() === y.toLowerCase()))) {
    score += 35;
    reasons.push(d.scoring.sharesSectors);
  }
  if (a.stages.some((s) => b.stages.includes(s))) {
    score += 30;
    reasons.push(d.scoring.sameStageFocus);
  }
  if (a.geographies.some((g) => b.geographies.some((h) => geoCovers(g, h) || geoCovers(h, g)))) {
    score += 20;
    reasons.push(d.scoring.sharesGeography);
  }
  if (a.ticket_min_usd <= b.ticket_max_usd && b.ticket_min_usd <= a.ticket_max_usd) {
    score += 15;
    reasons.push(d.scoring.similarTicket);
  }

  return { score, reasons };
}
