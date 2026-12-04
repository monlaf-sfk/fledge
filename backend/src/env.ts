export type Config = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  posthogKey: string;
  posthogHost: string;
  emailDomain: string;
  passwordSecret: string;
  dailyCount: number;
  cronSecret: string;
};

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`missing env ${key}`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Number.parseInt(env.BOT_DAILY_COUNT ?? "2", 10);
  return {
    supabaseUrl: required(env, "SUPABASE_URL"),
    supabaseAnonKey: required(env, "SUPABASE_ANON_KEY"),
    posthogKey: env.POSTHOG_KEY?.trim() ?? "",
    posthogHost: env.POSTHOG_HOST?.trim() || "https://eu.i.posthog.com",
    emailDomain: env.BOT_EMAIL_DOMAIN?.trim() || "accounts.example.com",
    passwordSecret: required(env, "BOT_PASSWORD_SECRET"),
    dailyCount:
      Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10) : 2,
    cronSecret: env.CRON_SECRET?.trim() ?? "",
  };
}
