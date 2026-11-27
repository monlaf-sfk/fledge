// Generated startup mark: the product has no logo uploads, so every startup gets
// a stable, brand-coloured monogram derived from its name. This keeps the battle
// cards visually rich without inventing or storing fake image URLs.
const PALETTES = [
  ["#1f3d31", "#f4efe4"],
  ["#ff5a1f", "#fff7ed"],
  ["#14261f", "#f6c453"],
  ["#4a5a52", "#f4efe4"],
  ["#7c3aed", "#f4efe4"],
  ["#0f766e", "#f4efe4"],
  ["#b45309", "#fff7ed"],
] as const;

function hashName(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function StartupMark({
  name,
  size = 56,
  className = "",
}: {
  name: string;
  size?: number;
  className?: string;
}) {
  const [background, foreground] = PALETTES[hashName(name) % PALETTES.length];
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <span
      aria-hidden
      className={`inline-grid shrink-0 place-items-center rounded-2xl font-display font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${background}, color-mix(in srgb, ${background} 68%, #000))`,
        color: foreground,
        fontSize: Math.round(size * 0.36),
        lineHeight: 1,
      }}
    >
      {initials || "★"}
    </span>
  );
}
