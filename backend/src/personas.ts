import {
  classifyIndustry,
  fundingFor,
  GEOGRAPHIES,
  geographyFor,
  INDUSTRIES,
  INVESTOR_TYPES,
  lookingFor,
  STAGES,
  stageFor,
  teamSizeFor,
  tractionFor,
  type Industry,
  type InvestorType,
  type Stage,
} from "./classify.js";
import { fnv1a, pick, pickMany } from "./hash.js";

export type ProjectRow = {
  id: string;
  name: string;
  description: string;
  author: string;
  bio: string;
  website: string;
  github: string;
  demo: string;
  logo: string;
  cohort?: string;
};

export type StartupDraft = {
  card: {
    name: string;
    pitch: string;
    problem: string;
    industry: string;
    stage: Stage;
    geography: string;
    traction_range: string;
    funding_target_usd: number;
    team_size: number;
    looking_for: InvestorType[];
    logo_url: string;
  };
  private: {
    founder_name: string;
    founder_bio: string;
    linkedin_url: string;
    contact_email: string;
    deck_url: string;
    detailed_metrics: string;
  };
};

export type InvestorDraft = {
  card: {
    display_name: string;
    investor_type: InvestorType;
    thesis: string;
    industries: string[];
    stages: Stage[];
    geographies: string[];
    ticket_min_usd: number;
    ticket_max_usd: number;
    portfolio: string;
    logo_url: string;
  };
  private: {
    contact_email: string;
    linkedin_url: string;
    website_url: string;
  };
};

function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return (at > max * 0.5 ? cut.slice(0, at) : cut).trim();
}

function pitchFor(project: ProjectRow): string {
  const clean = project.description.replace(/\s+/g, " ").trim();
  const sentence = clean.split(/(?<=[.!?])\s+/)[0] ?? clean;
  let pitch = shorten(sentence, 140);
  if (pitch.length < 10) pitch = shorten(`${project.name} — ${clean}`, 140);
  if (pitch.length < 10)
    pitch = shorten(`${project.name} for early users`, 140);
  return pitch;
}

// nFactorial rows carry the logo from the projects page. Rows from the other
// datasets usually do not, so derive an icon from the site: a GitHub owner's
// avatar or the site's favicon. This keeps every account card from looking empty.
function logoFor(project: ProjectRow): string {
  if (project.logo) return project.logo;
  const url = project.website || project.demo || project.github;
  if (!url) return "";
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    if (host === "github.com") {
      const owner = parsed.pathname.split("/").filter(Boolean)[0];
      if (owner) return `https://github.com/${owner}.png?size=128`;
    }
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
  } catch {
    return "";
  }
}

export function startupFromProject(
  project: ProjectRow,
  contactEmail: string,
): StartupDraft {
  const seed = fnv1a(project.id);
  const stage = stageFor(seed);
  const text = `${project.name} ${project.description}`;
  const industry: Industry = classifyIndustry(text);

  return {
    card: {
      name: shorten(project.name, 80) || "Untitled startup",
      pitch: pitchFor(project),
      problem: shorten(project.description, 600),
      industry,
      stage,
      geography: geographyFor(seed),
      traction_range: tractionFor(stage, seed),
      funding_target_usd: fundingFor(stage, seed),
      team_size: teamSizeFor(seed),
      looking_for: lookingFor(stage),
      logo_url: logoFor(project),
    },
    private: {
      founder_name: shorten(project.author || project.name, 80),
      founder_bio: shorten(project.bio, 600),
      linkedin_url: "",
      contact_email: contactEmail,
      deck_url: project.demo || project.website || project.github || "",
      detailed_metrics: "",
    },
  };
}

const FUNDS = [
  "Steppe Ventures",
  "Nomad Capital",
  "Turan Partners",
  "Alatau Capital",
  "Saryarka Ventures",
  "Zhetysu Fund",
  "Astana Angels",
  "Syrdarya Capital",
  "Irtysh Partners",
  "Mangystau Ventures",
  "Tarbagatai Capital",
  "Kokshetau Angels",
];

const ANGELS = [
  "Dias Akhmetov",
  "Aruzhan Suleimenova",
  "Timur Bekzhanov",
  "Madina Karimova",
  "Nurlan Zhaksylyk",
  "Aigerim Omarova",
  "Yerlan Tolegen",
  "Dana Ibraeva",
  "Askar Kassenov",
  "Aliya Nurlanova",
];

const TICKETS: Record<InvestorType, [number, number]> = {
  angel: [10_000, 50_000],
  accelerator: [25_000, 100_000],
  vc: [100_000, 1_000_000],
  corporate: [250_000, 2_000_000],
};

export function investorFromIndex(index: number): InvestorDraft {
  const seed = fnv1a(`investor:${index}`);
  const type = pick(INVESTOR_TYPES, seed);
  const industries = pickMany(INDUSTRIES, seed, 3);
  const stages = pickMany(STAGES, seed, 2).sort(
    (a, b) => STAGES.indexOf(a) - STAGES.indexOf(b),
  );
  const geographies = pickMany(GEOGRAPHIES, seed + 7, 2);
  const [ticketMin, ticketMax] = TICKETS[type];

  const displayName =
    type === "angel"
      ? pick(ANGELS, seed)
      : type === "vc"
        ? pick(FUNDS, seed)
        : type === "accelerator"
          ? `${pick(FUNDS, seed)
              .replace(/(Ventures|Capital|Partners|Fund)$/, "")
              .trim()} Accelerator`
          : `${pick(FUNDS, seed)
              .replace(/(Ventures|Capital|Partners|Fund)$/, "")
              .trim()} Corporate VC`;

  const thesis = shorten(
    `${type === "angel" ? "Writing first cheques" : "Backing"} ${industries[0].toLowerCase()} and ${industries[1].toLowerCase()} teams across ${geographies.join(" and ")}. Leads ${stages.join(" and ")} rounds and stays hands-on with go-to-market.`,
    600,
  );

  return {
    card: {
      display_name: shorten(displayName, 80),
      investor_type: type,
      thesis,
      industries: [...industries],
      stages,
      geographies: [...geographies],
      ticket_min_usd: ticketMin,
      ticket_max_usd: ticketMax,
      portfolio: "",
      logo_url: "",
    },
    private: {
      contact_email: "",
      linkedin_url: "",
      website_url: "",
    },
  };
}

export const ORCHESTRATOR: InvestorDraft = {
  card: {
    display_name: "Fledge Seed Fund",
    investor_type: "vc",
    thesis:
      "Backs early Central Asian teams across fintech, AI and B2B software. Small first cheques, fast decisions, no board seats at pre-seed.",
    industries: [...INDUSTRIES],
    stages: [...STAGES],
    geographies: [...GEOGRAPHIES],
    ticket_min_usd: 50_000,
    ticket_max_usd: 500_000,
    portfolio: "",
    logo_url: "",
  },
  private: { contact_email: "", linkedin_url: "", website_url: "" },
};
