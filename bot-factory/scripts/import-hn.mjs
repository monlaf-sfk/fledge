// Fills data/real-startups.json with real, low-profile products from Hacker News
// "Show HN" posts. Public Algolia API, no credentials. Peerlist blocks automated
// requests (403), so this is the credential-free way to get real startups in.
//
// Usage: node scripts/import-hn.mjs [count]

import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../data/real-startups.json");
const COUNT = Math.min(Math.max(Number(process.argv[2] ?? 24), 1), 100);
const SEARCH = "https://hn.algolia.com/api/v1/search_by_date?tags=story,show_hn&hitsPerPage=100";

function text(value) {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function splitTitle(title) {
  const raw = text(title).replace(/^show hn:\s*/i, "");
  // Show HN titles are usually "Product – what it does".
  const [head, ...rest] = raw.split(/\s[–—-]\s/);
  return { name: head.trim(), tagline: rest.join(" — ").trim() };
}

function cleanName(title) {
  return splitTitle(title).name.replace(/\s*\(.*?\)\s*$/g, "").trim();
}

function cleanStory(story) {
  // Drop a leading greeting ("Hi HN, ...", "Hello HN!", "Hi All!") but keep the pitch.
  return text(story).replace(/^(hi|hello|hey)\b[^.!?]{0,80}[.!?]\s*/i, "");
}

// The tagline in the title is already a product pitch. Fall back to the post body only
// when it reads like a description, not a personal story ("I wanted to share...").
function describe(hit) {
  const tagline = splitTitle(hit.title).tagline;
  if (tagline.length >= 15) {
    const cleaned = tagline.replace(/^i (built|made|created)\s+/i, "").trim();
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  const story = cleanStory(hit.story_text);
  if (story.length < 20) return "";
  if (/^(i|we|my|our|a year ago|last year|when i)\b/i.test(story)) return "";
  return story;
}

async function main() {
  const seen = new Set();
  const projects = [];

  for (let page = 0; page < 3 && projects.length < COUNT; page += 1) {
    const res = await fetch(`${SEARCH}&page=${page}`, {
      headers: { "user-agent": "fledge-bot-factory/1.0" },
    });
    if (!res.ok) throw new Error(`hn api -> ${res.status}`);
    const body = await res.json();

    for (const hit of body.hits ?? []) {
      const name = cleanName(hit.title);
      if (!name || name.length < 2 || name.length > 40) continue;
      if (/[?!]$/.test(name)) continue;
      if (/\b(i|we|my|our)\b/i.test(name)) continue;

      const description = describe(hit);
      if (description.length < 20) continue;

      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      projects.push({
        id: `hn-${hit.objectID}`,
        name,
        description,
        author: text(hit.author),
        bio: "",
        website: text(hit.url),
        github: "",
        demo: "",
        logo: "",
        cohort: "show-hn",
      });

      if (projects.length >= COUNT) break;
    }
  }

  await writeFile(OUT, `${JSON.stringify(projects, null, 2)}\n`, "utf8");
  console.log(`wrote ${projects.length} Show HN startups -> ${OUT}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
