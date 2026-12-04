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
