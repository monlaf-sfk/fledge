import type { Role } from "./session.js";
import { slug } from "./hash.js";
import { investorFromIndex, type ProjectRow } from "./personas.js";

export type StartupRow = {
  id: string;
  owner_id: string | null;
  name: string;
  industry: string;
  stage: string;
  geography: string;
  funding_target_usd: number;
  created_at?: string;
};

export type InvestorRow = {
  id: string;
  owner_id: string | null;
  display_name: string;
  industries: string[];
  stages: string[];
  geographies: string[];
  ticket_min_usd: number;
  ticket_max_usd: number;
  created_at?: string;
};

// One existing managed account, recoverable from the public card tables plus the dataset.
// ownerId is checked after sign-in so a real card that happens to share a name is never
// treated as an account.
export type AccountCandidate = {
  email: string;
  role: Role;
  bucket: number;
  ownerId: string | null;
  startup?: StartupRow;
};

export function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

export function projectEmail(project: ProjectRow, domain: string): string {
  return `bot-${slug(project.id)}@${domain}`;
}

// The seeder numbers investors from the current card count, so the first seeded investor
// can be inv-11 (demo rows are present) rather than inv-1. Persona display names repeat,
// so map real cards to indices in creation order: the k-th card with a given name was
// created by the k-th index that produces that name.
function investorCards(
  investors: InvestorRow[],
  domain: string,
): { email: string; ownerId: string }[] {
  const real = investors
    .filter((row) => row.owner_id !== null)
    .slice()
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  if (real.length === 0) return [];

  // AccountSession investors were created with index = number of cards at that moment. The demo
  // rows and the orchestrator came first, so the smallest seeded index is
  // demoCount + 1 = totalCards - realCards + 1. Scanning from there avoids matching a
  // persona name that also exists at a low index.
  const firstIndex = investors.length - real.length + 1;
  const span = Math.max(40, real.length * 2 + 10);
  const indicesByName = new Map<string, number[]>();
  for (let index = firstIndex; index < firstIndex + span; index += 1) {
    const displayName = investorFromIndex(index).card.display_name;
    const indices = indicesByName.get(displayName) ?? [];
    indices.push(index);
    indicesByName.set(displayName, indices);
  }

  const out: { email: string; ownerId: string }[] = [];
  for (const row of real) {
    const index = indicesByName.get(row.display_name)?.shift();
    if (index === undefined) continue;
    out.push({
      email: `inv-${index}@${domain}`,
      ownerId: row.owner_id as string,
    });
  }
  return out;
}

export function collectAccountCandidates(
  startups: StartupRow[],
  investors: InvestorRow[],
  founders: ProjectRow[],
  domain: string,
  buckets: number,
): AccountCandidate[] {
  const out: Omit<AccountCandidate, "bucket">[] = [];
  const seen = new Set<string>();
  const push = (candidate: Omit<AccountCandidate, "bucket">) => {
    if (seen.has(candidate.email)) return;
    seen.add(candidate.email);
    out.push(candidate);
  };

  for (const card of investorCards(investors, domain))
    push({ email: card.email, role: "investor", ownerId: card.ownerId });

  // A founder account is recoverable only when its card name still matches the dataset row
  // that produced it. Demo cards have no owner and never match a dataset name.
  const projectsByName = new Map<string, ProjectRow>();
  for (const project of founders) {
    const key = normalizeName(project.name);
    if (!projectsByName.has(key)) projectsByName.set(key, project);
  }
  for (const row of startups) {
    if (row.owner_id === null) continue;
    const project = projectsByName.get(normalizeName(row.name));
    if (!project) continue;
    push({
      email: projectEmail(project, domain),
      role: "founder",
      ownerId: row.owner_id,
      startup: row,
    });
  }

  out.sort((a, b) => a.email.localeCompare(b.email));
  // Contiguous slices keep the buckets balanced, so buckets × limit always covers the
  // whole population. A hash bucket would leave one slice much larger than the rest.
  return out.map((candidate, index) => ({
    ...candidate,
    bucket: Math.min(buckets - 1, Math.floor((index * buckets) / out.length)),
  }));
}
