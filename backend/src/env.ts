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

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`missing env ${key}`);
  return value;
}

function integer(
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const parsed = Number.parseInt(env[key] ?? "", 10);
  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    supabaseUrl: required(env, "SUPABASE_URL"),
    supabaseAnonKey: required(env, "SUPABASE_ANON_KEY"),
    posthogKey: env.POSTHOG_KEY?.trim() ?? "",
    posthogHost: env.POSTHOG_HOST?.trim() || "https://eu.i.posthog.com",
    emailDomain: env.BOT_EMAIL_DOMAIN?.trim() || "accounts.example.com",
    passwordSecret: required(env, "BOT_PASSWORD_SECRET"),
    dailyCount: integer(env, "BOT_DAILY_COUNT", 2, 1, 10),
    activityBuckets: integer(env, "BOT_ACTIVITY_BUCKETS", 10, 1, 24),
    activityLimit: integer(env, "BOT_ACTIVITY_LIMIT", 15, 1, 25),
    cronSecret: env.CRON_SECRET?.trim() ?? "",
  };
}
