// Deterministic helpers. Every persona is derived from a stable seed so a re-run
// produces the same card for the same dataset row instead of a new random one.

export function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function pick<T>(items: readonly T[], seed: number): T {
  return items[seed % items.length];
}

export function pickMany<T>(
  items: readonly T[],
  seed: number,
  count: number,
): T[] {
  const pool = [...items];
  const out: T[] = [];
  let cursor = seed;
  while (out.length < count && pool.length > 0) {
    cursor = fnv1a(`${cursor}:${pool.length}`);
    out.push(pool.splice(cursor % pool.length, 1)[0]);
  }
  return out;
}

export function between(seed: number, min: number, max: number): number {
  return min + (seed % (max - min + 1));
}

export function slug(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
