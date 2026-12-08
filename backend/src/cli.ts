import { existsSync, readFileSync } from "node:fs";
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

function usage(): void {
  console.log(`Usage:
  npm run tick -- [--limit=N] [--dry-run]
  npm run plan

  plan      print the first cards in the dataset (no network, no writes). It does not
            check what is already seeded; tick skips cards that already exist.
  tick      create accounts, cards, swipes, matches, messages and battle votes
  --limit   how many founders this run creates (default SEED_DAILY_COUNT)
  --dry-run skip every write and only print the plan`);
}

async function main(): Promise<void> {
  const [, , command = "tick", ...rest] = process.argv;
  if (command === "help" || command === "--help") {
    usage();
    return;
  }
  if (command !== "tick" && command !== "plan") {
    usage();
    process.exitCode = 1;
    return;
  }

  const dryRun = command === "plan" || rest.includes("--dry-run");
  const limitArg = rest.find((arg) => arg.startsWith("--limit="));
  const limit = limitArg
    ? Number.parseInt(limitArg.split("=")[1], 10)
    : undefined;

  loadEnvFiles();
  const config = loadConfig();
  const result = await runTick(config, { dryRun, limit });
  console.log(JSON.stringify(result, null, 2));
  if (result.errors.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
