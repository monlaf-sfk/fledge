// Mirrors src/lib/scoring.ts so simulated card views and swipes carry the same
// score the real UI would have produced. Keep the weights in sync with the app.

const REGION_MEMBERS: Record<string, string[]> = {
  "Central Asia": ["Kazakhstan", "Uzbekistan", "Kyrgyzstan"],
  CIS: ["Kazakhstan", "Uzbekistan", "Kyrgyzstan", "Central Asia"],
};

type StartupLike = {
  industry: string;
  stage: string;
  geography: string;
  funding_target_usd: number;
};

type InvestorLike = {
  industries: string[];
  stages: string[];
  geographies: string[];
  ticket_min_usd: number;
  ticket_max_usd: number;
};

function geoCovers(investorGeo: string, startupGeo: string): boolean {
  return (
    investorGeo.toLowerCase() === startupGeo.toLowerCase() ||
    investorGeo === "Global" ||
    (REGION_MEMBERS[investorGeo]?.includes(startupGeo) ?? false)
  );
}

export function fitScore(startup: StartupLike, investor: InvestorLike): number {
  let score = 0;
  const industry = startup.industry.toLowerCase();

  if (investor.industries.some((i) => i.toLowerCase() === industry))
    score += 35;
  if (investor.stages.includes(startup.stage)) score += 30;
  if (investor.geographies.some((g) => geoCovers(g, startup.geography)))
    score += 20;
  else if (
    investor.geographies.some((g) =>
      REGION_MEMBERS[startup.geography]?.includes(g),
    )
  )
    score += 10;
  if (investor.ticket_min_usd <= startup.funding_target_usd) score += 15;

  return score;
}

// Founder ↔ founder networking fit, mirroring founderFit in src/lib/scoring.ts.
export function founderFit(a: StartupLike, b: StartupLike): number {
  let score = 0;
  if (a.industry.toLowerCase() === b.industry.toLowerCase()) score += 35;
  if (a.stage === b.stage) score += 30;
  if (a.geography.toLowerCase() === b.geography.toLowerCase()) score += 20;
  return score;
}

// Investor ↔ investor networking fit, mirroring investorFit in src/lib/scoring.ts.
export function investorFit(a: InvestorLike, b: InvestorLike): number {
  let score = 0;
  if (
    a.industries.some((x) =>
      b.industries.some((y) => x.toLowerCase() === y.toLowerCase()),
    )
  )
    score += 35;
  if (a.stages.some((s) => b.stages.includes(s))) score += 30;
  if (
    a.geographies.some((g) =>
      b.geographies.some((h) => geoCovers(g, h) || geoCovers(h, g)),
    )
  )
    score += 20;
  if (
    a.ticket_min_usd <= b.ticket_max_usd &&
    b.ticket_min_usd <= a.ticket_max_usd
  )
    score += 15;
  return score;
}
