import type { AccountSession } from "./session.js";
import type { InvestorDraft, StartupDraft } from "./personas.js";

// owner_id is unique, so a retried run hits 23505 instead of creating a second card.
const UNIQUE_VIOLATION = "23505";

// Private rows use the card id as primary key. Inserting blindly keeps this idempotent
// after a partial failure: a duplicate is ignored, an existing (possibly user-edited)
// row is never overwritten.
async function ensureStartupPrivate(
  account: AccountSession,
  startupId: string,
  priv: StartupDraft["private"],
): Promise<void> {
  const { error } = await account.client
    .from("startup_private")
    .insert({ startup_id: startupId, ...priv });
  if (error && error.code !== UNIQUE_VIOLATION) {
    throw new Error(
      `startup_private insert failed for ${account.email}: ${error.message}`,
    );
  }
}

async function ensureInvestorPrivate(
  account: AccountSession,
  investorId: string,
  priv: InvestorDraft["private"],
): Promise<void> {
  const { error } = await account.client
    .from("investor_private")
    .insert({ investor_id: investorId, ...priv });
  if (error && error.code !== UNIQUE_VIOLATION) {
    throw new Error(
      `investor_private insert failed for ${account.email}: ${error.message}`,
    );
  }
}

export async function ensureStartupCard(
  account: AccountSession,
  draft: StartupDraft,
): Promise<string> {
  const existing = await account.client
    .from("startups")
    .select("id")
    .eq("owner_id", account.userId)
    .maybeSingle();
  if (existing.data?.id) {
    await ensureStartupPrivate(account, existing.data.id, draft.private);
    return existing.data.id;
  }

  const { data, error } = await account.client
    .from("startups")
    .insert({ owner_id: account.userId, ...draft.card })
    .select("id")
    .single();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      const again = await account.client
        .from("startups")
        .select("id")
        .eq("owner_id", account.userId)
        .single();
      if (again.data?.id) {
        await ensureStartupPrivate(account, again.data.id, draft.private);
        return again.data.id;
      }
    }
    throw new Error(
      `startup insert failed for ${account.email}: ${error.message}`,
    );
  }

  await ensureStartupPrivate(account, data.id, draft.private);
  return data.id;
}

export async function ensureInvestorCard(
  account: AccountSession,
  draft: InvestorDraft,
): Promise<string> {
  const existing = await account.client
    .from("investor_profiles")
    .select("id")
    .eq("owner_id", account.userId)
    .maybeSingle();
  if (existing.data?.id) {
    await ensureInvestorPrivate(account, existing.data.id, draft.private);
    return existing.data.id;
  }

  const { data, error } = await account.client
    .from("investor_profiles")
    .insert({ owner_id: account.userId, ...draft.card })
    .select("id")
    .single();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      const again = await account.client
        .from("investor_profiles")
        .select("id")
        .eq("owner_id", account.userId)
        .single();
      if (again.data?.id) {
        await ensureInvestorPrivate(account, again.data.id, draft.private);
        return again.data.id;
      }
    }
    throw new Error(
      `investor insert failed for ${account.email}: ${error.message}`,
    );
  }

  await ensureInvestorPrivate(account, data.id, draft.private);
  return data.id;
}
