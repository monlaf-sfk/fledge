import {
  INVESTOR_COLUMNS,
  STARTUP_COLUMNS,
  type InvestorCard,
  type StartupCard,
} from "./catalog";
import type { Role } from "@/app/auth/actions";
import type { Session } from "./session";

export type StartupPrivate = {
  founder_name: string;
  founder_bio: string;
  linkedin_url: string;
  contact_email: string;
  deck_url: string;
  detailed_metrics: string;
};
export type InvestorPrivate = { contact_email: string; linkedin_url: string; website_url: string };

export type MatchKind = "founder_investor" | "founder_founder" | "investor_investor";

export type StartupWithPrivate = StartupCard & { private: StartupPrivate | null };
export type InvestorWithPrivate = InvestorCard & { private: InvestorPrivate | null };

type MatchBase = {
  id: string;
  created_at: string;
  is_demo: boolean;
  kind: MatchKind;
  startup_id: string | null;
  investor_id: string | null;
  founder_a_id: string | null;
  founder_b_id: string | null;
  investor_a_id: string | null;
  investor_b_id: string | null;
};

export type MatchRow = MatchBase & {
  startup: StartupWithPrivate | null;
  investor: InvestorWithPrivate | null;
  founder_a: StartupWithPrivate | null;
  founder_b: StartupWithPrivate | null;
  investor_a: InvestorWithPrivate | null;
  investor_b: InvestorWithPrivate | null;
};

export type MatchView =
  | { otherRole: "founder"; card: StartupWithPrivate; name: string; isDemo: boolean }
  | { otherRole: "investor"; card: InvestorWithPrivate; name: string; isDemo: boolean };

export type MatchListItem = {
  id: string;
  title: string;
  subtitle: string;
  isDemo: boolean;
  otherRole: "founder" | "investor";
};

const STARTUP_SELECT = `${STARTUP_COLUMNS}, private:startup_private(*)`;
const INVESTOR_SELECT = `${INVESTOR_COLUMNS}, private:investor_private(*)`;

// Hydrate a batch of match rows with both possible cards and their unlocked private data.
// RLS already restricts matches to the current user; private embeds are restricted by the
// same matched-party rules, so an unrelated card simply comes back with private = null.
async function hydrate({ supabase }: Session, rows: MatchBase[]): Promise<MatchRow[]> {
  const startupIds = new Set<string>();
  const investorIds = new Set<string>();
  for (const row of rows) {
    for (const id of [row.startup_id, row.founder_a_id, row.founder_b_id]) {
      if (id) startupIds.add(id);
    }
    for (const id of [row.investor_id, row.investor_a_id, row.investor_b_id]) {
      if (id) investorIds.add(id);
    }
  }

  const startupList = [...startupIds];
  const investorList = [...investorIds];
  const [startupsRes, investorsRes] = await Promise.all([
    startupList.length
      ? supabase.from("startups").select(STARTUP_SELECT).in("id", startupList)
      : Promise.resolve({ data: [] as StartupWithPrivate[] }),
    investorList.length
      ? supabase.from("investor_profiles").select(INVESTOR_SELECT).in("id", investorList)
      : Promise.resolve({ data: [] as InvestorWithPrivate[] }),
  ]);

  const startups = new Map<string, StartupWithPrivate>();
  for (const card of (startupsRes.data ?? []) as StartupWithPrivate[]) {
    startups.set(card.id, card);
  }
  const investors = new Map<string, InvestorWithPrivate>();
  for (const card of (investorsRes.data ?? []) as InvestorWithPrivate[]) {
    investors.set(card.id, card);
  }

  return rows.map((row) => ({
    ...row,
    startup: row.startup_id ? startups.get(row.startup_id) ?? null : null,
    investor: row.investor_id ? investors.get(row.investor_id) ?? null : null,
    founder_a: row.founder_a_id ? startups.get(row.founder_a_id) ?? null : null,
    founder_b: row.founder_b_id ? startups.get(row.founder_b_id) ?? null : null,
    investor_a: row.investor_a_id ? investors.get(row.investor_a_id) ?? null : null,
    investor_b: row.investor_b_id ? investors.get(row.investor_b_id) ?? null : null,
  }));
}

// RLS returns only matches where the user is a party, with private details unlocked.
export async function loadMatches(session: Session) {
  const { data } = await session.supabase
    .from("matches")
    .select("*")
    .order("created_at", { ascending: false });
  return hydrate(session, (data ?? []) as unknown as MatchBase[]);
}

// Matches created strictly after `since`, oldest first. Used by the in-app match notifier.
export async function loadMatchesSince(session: Session, since: string) {
  const { data } = await session.supabase
    .from("matches")
    .select("*")
    .gt("created_at", since)
    .order("created_at", { ascending: true })
    .limit(10);
  return hydrate(session, (data ?? []) as unknown as MatchBase[]);
}

export async function loadMatch(session: Session, id: string) {
  const { data } = await session.supabase.from("matches").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  const rows = await hydrate(session, [data as unknown as MatchBase]);
  return rows[0] ?? null;
}

// The card/name of the other participant, whatever the match direction. For same-role
// matches the current user's own card is one side; the other side is what the UI shows.
export function getMatchView(
  match: MatchRow,
  role: Role,
  userId: string,
  ownCardId: string | null,
): MatchView | null {
  if (match.kind === "founder_founder") {
    const a = match.founder_a;
    const b = match.founder_b;
    if (!a || !b) return null;
    const other =
      a.id === ownCardId || a.owner_id === userId ? b :
      b.id === ownCardId || b.owner_id === userId ? a : null;
    if (!other) return null;
    return {
      otherRole: "founder",
      card: other,
      name: other.private?.founder_name ?? other.name,
      isDemo: other.is_demo,
    };
  }

  if (match.kind === "investor_investor") {
    const a = match.investor_a;
    const b = match.investor_b;
    if (!a || !b) return null;
    const other =
      a.id === ownCardId || a.owner_id === userId ? b :
      b.id === ownCardId || b.owner_id === userId ? a : null;
    if (!other) return null;
    return {
      otherRole: "investor",
      card: other,
      name: other.display_name,
      isDemo: other.is_demo,
    };
  }

  if (role === "founder") {
    const other = match.investor;
    if (!other) return null;
    return {
      otherRole: "investor",
      card: other,
      name: other.display_name,
      isDemo: other.is_demo,
    };
  }

  const other = match.startup;
  if (!other) return null;
  return {
    otherRole: "founder",
    card: other,
    name: other.private?.founder_name ?? other.name,
    isDemo: other.is_demo,
  };
}
