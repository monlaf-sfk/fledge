export type Config = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  posthogKey: string;
  posthogHost: string;
  emailDomain: string;
  passwordSecret: string;
  dailyCount: number;
  activityBuckets: number;
  activityLimit: number;
  cronSecret: string;
};

function firstEnv(env: NodeJS.ProcessEnv, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = env[key]?.trim();
    if (value) return value;
  }
  return undefined;
}

function requiredAny(env: NodeJS.ProcessEnv, keys: string[]): string {
  const value = firstEnv(env, keys);
  if (!value) throw new Error(`missing env ${keys[0]}`);
  return value;
}

function integerAny(
  env: NodeJS.ProcessEnv,
  keys: string[],
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = firstEnv(env, keys);
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    supabaseUrl: requiredAny(env, ["SUPABASE_URL"]),
    supabaseAnonKey: requiredAny(env, ["SUPABASE_ANON_KEY"]),
    posthogKey: firstEnv(env, ["POSTHOG_KEY", "NEXT_PUBLIC_POSTHOG_KEY"]) ?? "",
    posthogHost: env.POSTHOG_HOST?.trim() || "https://eu.i.posthog.com",
    emailDomain:
      firstEnv(env, ["SEED_EMAIL_DOMAIN", "BOT_EMAIL_DOMAIN"]) ||
      "bots.example.com",
    passwordSecret: requiredAny(env, [
      "SEED_PASSWORD_SECRET",
      "BOT_PASSWORD_SECRET",
    ]),
    dailyCount: integerAny(
      env,
      ["SEED_DAILY_COUNT", "BOT_DAILY_COUNT"],
      2,
      1,
      10,
    ),
    activityBuckets: integerAny(
      env,
      ["ACTIVITY_BUCKETS", "BOT_ACTIVITY_BUCKETS"],
      10,
      1,
      24,
    ),
    activityLimit: integerAny(
      env,
      ["ACTIVITY_LIMIT", "BOT_ACTIVITY_LIMIT"],
      15,
      1,
      25,
    ),
    cronSecret: env.CRON_SECRET?.trim() ?? "",
  };
}
