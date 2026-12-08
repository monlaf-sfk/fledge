import { loadConfig } from "../src/env.js";
import { runTick } from "../src/tick.js";

// Vercel Hobby runs this once per day. Vercel sends `Authorization: Bearer <CRON_SECRET>`
// automatically when CRON_SECRET is set on the project.
export const maxDuration = 60;

type Req = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
};

type Res = {
  status(code: number): Res;
  json(body: unknown): void;
};

export default async function handler(req: Req, res: Res): Promise<void> {
  if (req.method !== "GET" && req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  const config = loadConfig();
  if (config.cronSecret) {
    const raw = req.headers.authorization;
    const header = Array.isArray(raw) ? raw[0] : raw;
    if (header !== `Bearer ${config.cronSecret}`) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
  }

  try {
    res.status(200).json(await runTick(config));
  } catch (error) {
    res
      .status(500)
      .json({ error: error instanceof Error ? error.message : String(error) });
  }
}
