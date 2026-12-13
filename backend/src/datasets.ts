import nfactorial2026 from "../data/nfactorial-2026.json" with { type: "json" };
import nfactorialData from "../data/nfactorial-2025.json" with { type: "json" };
import realData from "../data/real-startups.json" with { type: "json" };
import type { ProjectRow } from "./personas.js";

// Every project the seeder can turn into a founder account, in seeding order.
export const FOUNDER_PROJECTS = [
  ...(nfactorial2026 as unknown as ProjectRow[]),
  ...(nfactorialData as unknown as ProjectRow[]),
  ...(realData as unknown as ProjectRow[]),
];
