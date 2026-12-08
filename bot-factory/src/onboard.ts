import type { Bot } from "./bot.js";
import type { InvestorDraft, StartupDraft } from "./personas.js";

// owner_id is unique, so a retried run hits 23505 instead of creating a second card.
const UNIQUE_VIOLATION = "23505";

// Private rows use the card id as primary key. Inserting blindly keeps this idempotent
// after a partial failure: a duplicate is ignored, an existing (possibly user-edited)
// row is never overwritten.
async function ensureStartupPrivate(
  bot: Bot,
  startupId: string,
  priv: StartupDraft["private"],
): Promise<void> {
  const { error } = await bot.client
    .from("startup_private")
    .insert({ startup_id: startupId, ...priv });
  if (error && error.code !== UNIQUE_VIOLATION) {
    throw new Error(
      `startup_private insert failed for ${bot.email}: ${error.message}`,
    );
  }
}

async function ensureInvestorPrivate(
  bot: Bot,
  investorId: string,
  priv: InvestorDraft["private"],
): Promise<void> {
  const { error } = await bot.client
    .from("investor_private")
    .insert({ investor_id: investorId, ...priv });
  if (error && error.code !== UNIQUE_VIOLATION) {
    throw new Error(
      `investor_private insert failed for ${bot.email}: ${error.message}`,
    );
  }
}

export async function ensureStartupCard(
  bot: Bot,
  draft: StartupDraft,
): Promise<string> {
  const existing = await bot.client
    .from("startups")
    .select("id")
    .eq("owner_id", bot.userId)
    .maybeSingle();
  if (existing.data?.id) {
    await ensureStartupPrivate(bot, existing.data.id, draft.private);
    return existing.data.id;
  }

  const { data, error } = await bot.client
    .from("startups")
    .insert({ owner_id: bot.userId, ...draft.card })
    .select("id")
    .single();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      const again = await bot.client
        .from("startups")
        .select("id")
        .eq("owner_id", bot.userId)
        .single();
      if (again.data?.id) {
        await ensureStartupPrivate(bot, again.data.id, draft.private);
        return again.data.id;
      }
    }
    throw new Error(`startup insert failed for ${bot.email}: ${error.message}`);
  }

  await ensureStartupPrivate(bot, data.id, draft.private);
  return data.id;
}

export async function ensureInvestorCard(
  bot: Bot,
  draft: InvestorDraft,
): Promise<string> {
  const existing = await bot.client
    .from("investor_profiles")
    .select("id")
    .eq("owner_id", bot.userId)
    .maybeSingle();
  if (existing.data?.id) {
    await ensureInvestorPrivate(bot, existing.data.id, draft.private);
    return existing.data.id;
  }

  const { data, error } = await bot.client
    .from("investor_profiles")
    .insert({ owner_id: bot.userId, ...draft.card })
    .select("id")
    .single();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      const again = await bot.client
        .from("investor_profiles")
        .select("id")
        .eq("owner_id", bot.userId)
        .single();
      if (again.data?.id) {
        await ensureInvestorPrivate(bot, again.data.id, draft.private);
        return again.data.id;
      }
    }
    throw new Error(
      `investor insert failed for ${bot.email}: ${error.message}`,
    );
  }

  await ensureInvestorPrivate(bot, data.id, draft.private);
  return data.id;
}
