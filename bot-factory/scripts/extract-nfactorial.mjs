// Regenerates data/nfactorial-2025.json from the public projects page.
//
// The page is a Vite app; the whole project list is one JS array literal inside an
// /assets/*.js bundle. We download the bundle, pull the array out by balancing brackets,
// evaluate it in a sandbox with the few identifiers it references, and normalise it.
// Nothing is scraped at runtime: the snapshot is committed and the seeder reads the JSON.

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://projects.nfactorial.school";
const YEAR = Number(process.argv[2] ?? 2025);
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../data", `nfactorial-${YEAR}.json`);

async function fetchText(url) {
  const res = await fetch(url, { headers: { "user-agent": "fledge-bot-factory/1.0 (+seed snapshot)" } });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.text();
}

// The page HTML lists the bundle files it loads.
function bundleUrls(html) {
  const found = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[A-Za-z0-9._-]+\.js)"/g)) {
    found.add(SITE + m[1]);
  }
  return [...found];
}

// Locate `j=[{year:2022` and return the array source between the balanced brackets.
function extractArraySource(source) {
  const start = source.indexOf("=[{year:2022");
  if (start === -1) throw new Error("project array not found in bundle");
  const open = start + 1;
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const c = source[i];
    if (c === "[") depth += 1;
    else if (c === "]") {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  throw new Error("unbalanced project array");
}

// The array references a couple of module-level constants (e.g. a shared logo path).
function referencedConsts(source, arraySource) {
  // Bundled code declares these as part of a comma chain (`V={...},P="...",j=[...]`),
  // so match any `NAME="literal"` assignment rather than requiring const/let/var.
  const declared = new Map();
  for (const m of source.matchAll(/([A-Za-z_$][\w$]*)\s*=\s*("(?:[^"\\]|\\.)*")/g)) {
    declared.set(m[1], m[2]);
  }
  const used = new Set();
  for (const m of arraySource.matchAll(/[^.\w$]([A-Za-z_$][\w$]*)\s*[,}\]]/g)) {
    if (declared.has(m[1])) used.add(m[1]);
  }
  return [...used].map((name) => [name, JSON.parse(declared.get(name))]);
}

const ABSOLUTE = /^(https?:)?\/\//i;

function normaliseLogo(logo) {
  if (!logo) return "";
  if (ABSOLUTE.test(logo)) return logo;
  return SITE + (logo.startsWith("/") ? "" : "/") + logo;
}

function clean(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

async function main() {
  const html = await fetchText(`${SITE}/`);
  let source = null;
  for (const url of bundleUrls(html)) {
    const text = await fetchText(url);
    if (text.includes("=[{year:2022")) {
      source = text;
      break;
    }
  }
  if (!source) throw new Error("no bundle contained the project array");

  const arraySource = extractArraySource(source);
  const args = referencedConsts(source, arraySource);
  const evaluate = new Function(...args.map(([n]) => n), `return ${arraySource};`);
  const rows = evaluate(...args.map(([, v]) => v));

  const projects = rows
    .filter((row) => row.year === YEAR)
    .map((row) => ({
      id: clean(row.id) || `${row.year}-${clean(row.name).toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name: clean(row.name),
      description: clean(row.desc),
      author: clean(row.author),
      bio: clean(row.bio),
      website: clean(row.website),
      github: clean(row.github),
      demo: clean(row.demo),
      logo: normaliseLogo(clean(row.logo)),
      cohort: clean(row.source) || "incubator",
    }))
    .filter((row) => row.name && row.description);

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(projects, null, 2)}\n`, "utf8");
  console.log(`wrote ${projects.length} projects for ${YEAR} -> ${OUT}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
