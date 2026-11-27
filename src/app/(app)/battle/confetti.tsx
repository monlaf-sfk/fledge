"use client";

import { useEffect, useState, type CSSProperties } from "react";

const COLORS = ["#ff5a1f", "#f6c453", "#1f3d31", "#f4efe4", "#7c3aed"];

// A tiny CSS-only celebration. Pieces disappear on their own; reduced-motion
// users get no confetti because the stylesheet hides them.
export function Confetti({ pieces = 30 }: { pieces?: number }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      {Array.from({ length: pieces }, (_, index) => (
        <span
          key={index}
          className="confetti-piece"
          style={
            {
              left: `${(index * 37) % 100}%`,
              background: COLORS[index % COLORS.length],
              "--dx": `${(index % 2 ? 1 : -1) * ((index * 13) % 90)}px`,
              "--rot": `${360 + ((index * 47) % 720)}deg`,
              "--dur": `${2.8 + (index % 5) * 0.35}s`,
              "--delay": `${(index % 7) * 0.08}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
