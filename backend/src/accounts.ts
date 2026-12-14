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
// treated as a managed account.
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

// The seeder numbers investors by the number of cards present when the account is created,
// so an account's index is its position in the investor-card creation order (minus one), and
// user cards created in between consume positions too. Display names are deterministic, so
// recover the index by aligning each card's creation position with the persona name at that
// index. The offset covers demo rows that were deleted after the accounts were created.
function investorCards(
  investors: InvestorRow[],
  domain: string,
): { email: string; ownerId: string }[] {
  const sorted = investors
    .slice()
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));

  const matches = (row: InvestorRow, offset: number) => {
    if (row.owner_id === null) return false;
    const position = sorted.indexOf(row);
    const index = position + offset;
    if (index < 1) return false;
    return investorFromIndex(index).card.display_name === row.display_name;
  };

  let bestOffset = 0;
  let bestScore = -1;
  for (let offset = 0; offset <= 40; offset += 1) {
    let score = 0;
    for (const row of sorted) if (matches(row, offset)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestOffset = offset;
    }
  }

  const out: { email: string; ownerId: string }[] = [];
  for (let position = 0; position < sorted.length; position += 1) {
    const row = sorted[position];
    if (row.owner_id === null) continue;
    const index = position + bestOffset;
    if (index < 1) continue;
    if (investorFromIndex(index).card.display_name !== row.display_name)
      continue;
    out.push({ email: `inv-${index}@${domain}`, ownerId: row.owner_id });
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

  // A seeded founder account is recoverable only when its card name still matches the
  // dataset row that produced it. Demo cards have no owner and never match a dataset name.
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
