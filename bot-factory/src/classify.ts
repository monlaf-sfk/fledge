// Option lists and classification rules. The lists mirror src/lib/catalog.ts in the
// Fledge app: the database checks and the fit score rely on these exact spellings,
// so keep them in sync when the app catalog changes.

export const INDUSTRIES = [
  "Fintech",
  "B2B SaaS",
  "Edtech",
  "Healthtech",
  "E-commerce",
  "Logistics",
  "Climate",
  "AI/ML",
  "Marketplaces",
  "Agritech",
] as const;
export type Industry = (typeof INDUSTRIES)[number];

export const STAGES = ["idea", "pre_seed", "seed", "series_a"] as const;
export type Stage = (typeof STAGES)[number];

export const GEOGRAPHIES = [
  "Kazakhstan",
  "Uzbekistan",
  "Kyrgyzstan",
  "Central Asia",
  "CIS",
  "Global",
] as const;

export const TRACTION_RANGES = [
  "Pre-revenue",
  "<$1K MRR",
  "$1–10K MRR",
  "$10–50K MRR",
  "$50K+ MRR",
] as const;

export const INVESTOR_TYPES = [
  "angel",
  "vc",
  "accelerator",
  "corporate",
] as const;
export type InvestorType = (typeof INVESTOR_TYPES)[number];

// Order matters: a concrete domain beats the generic "AI" signal.
const RULES: { industry: Industry; re: RegExp }[] = [
  {
    industry: "Fintech",
    re: /\b(fintech|payment|bank|invoice|accounting|ledger|tax|payroll|budget|mortgage|loan|salary|crypto|wallet|kaspi|finance|financial|invest|trading|equity)\b/i,
  },
  {
    industry: "Edtech",
    re: /\b(learn|learning|study|education|school|student|course|ielts|sat|ent|exam|tutor|university|admission|flashcard|teaching)\b/i,
  },
  {
    industry: "Healthtech",
    re: /\b(health|mental|therapy|meditation|nutrition|calorie|fitness|workout|medical|sleep|dementia|symptom|doctor|patient|wellness)\b/i,
  },
  {
    industry: "E-commerce",
    re: /\b(shop|ecommerce|e-commerce|store|retail|amazon|seller|listing|cart|checkout)\b/i,
  },
  {
    industry: "Logistics",
    re: /\b(delivery|logistics|shipping|route|warehouse|freight|transport|fleet|supply chain)\b/i,
  },
  {
    industry: "Climate",
    re: /\b(climate|carbon|emission|energy|solar|sustainab|recycl|green|environment)\b/i,
  },
  {
    industry: "Agritech",
    re: /\b(farm|agri|agro|crop|livestock|harvest|soil|irrigation)\b/i,
  },
  {
    industry: "Marketplaces",
    re: /\b(marketplace|peer-to-peer|p2p|booking|rental|classifieds|two-sided)\b/i,
  },
  {
    industry: "AI/ML",
    re: /\b(ai|a\.i\.|gpt|llm|agent|agentic|machine learning|neural|model|chatbot|assistant|copilot)\b/i,
  },
];

export function classifyIndustry(text: string): Industry {
  for (const rule of RULES) {
    if (rule.re.test(text)) return rule.industry;
  }
  return "B2B SaaS";
}

export function stageFor(seed: number): Stage {
  const roll = seed % 100;
  if (roll < 30) return "idea";
  if (roll < 62) return "pre_seed";
  if (roll < 92) return "seed";
  return "series_a";
}

export function tractionFor(stage: Stage, seed: number): string {
  if (stage === "idea") return TRACTION_RANGES[0];
  if (stage === "pre_seed") return TRACTION_RANGES[seed % 2];
  if (stage === "seed") return TRACTION_RANGES[2 + (seed % 2)];
  return TRACTION_RANGES[3 + (seed % 2)];
}

export function fundingFor(stage: Stage, seed: number): number {
  const band: Record<Stage, [number, number]> = {
    idea: [50_000, 150_000],
    pre_seed: [150_000, 500_000],
    seed: [500_000, 1_500_000],
    series_a: [2_000_000, 5_000_000],
  };
  const [min, max] = band[stage];
  const steps = 10;
  const value = min + Math.floor((seed % steps) * ((max - min) / (steps - 1)));
  return Math.round(value / 5_000) * 5_000;
}

export function teamSizeFor(seed: number): number {
  return 1 + (seed % 5);
}

export function geographyFor(seed: number): string {
  const roll = seed % 100;
  if (roll < 78) return "Kazakhstan";
  if (roll < 88) return "Central Asia";
  if (roll < 95) return "CIS";
  return "Global";
}

export function lookingFor(stage: Stage): InvestorType[] {
  if (stage === "idea") return ["angel"];
  if (stage === "pre_seed") return ["angel", "accelerator"];
  if (stage === "seed") return ["angel", "vc"];
  return ["vc", "corporate"];
}
