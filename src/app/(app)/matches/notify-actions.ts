"use server";

import { getMatchView, loadMatchesSince } from "@/lib/matches";
import { requireSession } from "@/lib/session";

export type NewMatch = { id: string; name: string; createdAt: string };

// Without `since` the client only learns the server clock, so a first visit does
// not replay every old match as "new".
export async function pollNewMatches(since: string | null): Promise<{ now: string; matches: NewMatch[] }> {
  const now = new Date().toISOString();
  const session = await requireSession();
  if (!since || !session.ownCardId) return { now, matches: [] };

  const rows = await loadMatchesSince(session, since);
  const matches: NewMatch[] = [];
  for (const row of rows) {
    const view = getMatchView(row, session.role, session.userId, session.ownCardId);
    if (view) matches.push({ id: row.id, name: view.name, createdAt: row.created_at });
  }
  return { now, matches };
}
