import { existsSync, readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { runActivity } from "./activity.js";
import { loadConfig } from "./env.js";
import { runTick } from "./tick.js";

// Minimal .env loader so the CLI works without shell sourcing.
function loadEnvFiles(): void {
  for (const file of [".env.local", ".env"]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match) continue;
      const [, key, raw] = match;
      if (process.env[key] !== undefined) continue;
      process.env[key] = raw.replace(/^["']|["']$/g, "");
    }
    return;
  }
}

function numberFlag(args: string[], name: string): number | undefined {
  const arg = args.find((item) => item.startsWith(`--${name}=`));
  if (!arg) return undefined;
  const parsed = Number.parseInt(arg.slice(arg.indexOf("=") + 1), 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function usage(): void {
  console.log(`Usage:
  npm run tick -- [--limit=N] [--dry-run]
  npm run plan
  npm run activity -- [--bucket=N] [--buckets=N] [--limit=N] [--all] [--delay-ms=N]

  plan      print the first cards in the dataset (no network, no writes). It does not
            check what is already seeded; tick skips cards that already exist.
  tick      seed accounts, cards, swipes, matches, messages and battle votes
  activity  sign existing managed accounts back in and record their daily views
  --limit   tick: how many founders to create (default SEED_DAILY_COUNT);
            activity: sign-in cap per invocation (default ACTIVITY_LIMIT)
  --dry-run skip every write and only print the plan
  --bucket  activity: which slice of accounts to process (default: current UTC hour)
  --buckets activity: number of slices (default ACTIVITY_BUCKETS)
  --all     activity: run every bucket in this process; pair with --delay-ms=300000
            to stay under the Supabase sign-in rate limit`);
}

async function main(): Promise<void> {
  const [, , command = "tick", ...rest] = process.argv;
  if (command === "help" || command === "--help") {
    usage();
    return;
  }
  if (command !== "tick" && command !== "plan" && command !== "activity") {
    usage();
    process.exitCode = 1;
    return;
  }

  loadEnvFiles();
  const config = loadConfig();

  if (command === "activity") {
    const buckets = numberFlag(rest, "buckets");
    const limit = numberFlag(rest, "limit");

    if (rest.includes("--all")) {
      const total = buckets ?? config.activityBuckets;
      const delay = numberFlag(rest, "delay-ms") ?? 300_000;
      const results = [];
      for (let bucket = 0; bucket < total; bucket += 1) {
        results.push(
          await runActivity(config, { bucket, buckets: total, limit }),
        );
        if (delay > 0 && bucket < total - 1) await sleep(delay);
      }
      console.log(JSON.stringify(results, null, 2));
      if (results.some((result) => result.errors.length > 0))
        process.exitCode = 1;
      return;
    }

    const result = await runActivity(config, {
      bucket: numberFlag(rest, "bucket"),
      buckets,
      limit,
    });
    console.log(JSON.stringify(result, null, 2));
    if (result.errors.length > 0) process.exitCode = 1;
    return;
  }

  const dryRun = command === "plan" || rest.includes("--dry-run");
  const limit = numberFlag(rest, "limit");
  const result = await runTick(config, { dryRun, limit });
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
