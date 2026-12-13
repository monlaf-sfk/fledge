import { runActivity } from "../src/activity.js";
import { loadConfig } from "../src/env.js";

// Returning sessions. The project registers one cron per bucket (vercel.json), so
// managed accounts signs in again over several hours without tripping the
// ~30 sign-in requests per 5 minutes per IP limit.
export const maxDuration = 60;

type Req = {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
};

type Res = {
  status(code: number): Res;
  json(body: unknown): void;
};

function header(req: Req, name: string): string | undefined {
  const raw = req.headers[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

function query(url: string | undefined, key: string): string | null {
  if (!url) return null;
  try {
    return new URL(url, "http://localhost").searchParams.get(key);
  } catch {
    return null;
  }
}

function numberParam(url: string | undefined, key: string): number | undefined {
  const raw = query(url, key);
  if (raw === null) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const config = loadConfig();
  if (config.cronSecret) {
    const auth = header(req, "authorization");
    if (auth !== `Bearer ${config.cronSecret}`) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
  }

  // A cron invocation carries the schedule that triggered it; the hour is the bucket.
  // Manual runs can pass ?bucket=N instead.
  let bucket = numberParam(req.url, "bucket");
  if (bucket === undefined) {
    const schedule = header(req, "x-vercel-cron-schedule");
    const hour = schedule?.trim().split(/\s+/)[1];
    if (hour !== undefined) {
      const parsed = Number.parseInt(hour, 10);
      if (Number.isFinite(parsed)) bucket = parsed;
    }
  }

  try {
    res.status(200).json(
      await runActivity(config, {
        bucket,
        limit: numberParam(req.url, "limit"),
      }),
    );
  } catch (error) {
    res
      .status(500)
      .json({ error: error instanceof Error ? error.message : String(error) });
  }
}
