import type { InvestorType, Stage } from "@/lib/catalog";
import type { Dictionary } from "./dictionaries";

// Display-only translations for canonical stored values. Values saved to the DB
// stay in English so existing rows and the scoring rules keep working.

export function stageLabel(d: Dictionary, stage: Stage | string): string {
  return d.catalog.stages[stage as Stage] ?? stage;
}

export function investorTypeLabel(d: Dictionary, type: InvestorType | string): string {
  return d.catalog.investorTypes[type as InvestorType] ?? type;
}

export function industryLabel(d: Dictionary, industry: string): string {
  return (d.catalog.industries as Record<string, string>)[industry] ?? industry;
}

export function geographyLabel(d: Dictionary, geography: string): string {
  return (d.catalog.geographies as Record<string, string>)[geography] ?? geography;
}

export function tractionLabel(d: Dictionary, range: string): string {
  return (d.catalog.traction as Record<string, string>)[range] ?? range;
}
