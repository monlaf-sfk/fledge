"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n/client";

const LINKS = [
  { href: "/discover", key: "discover" },
  { href: "/saved", key: "saved" },
  { href: "/matches", key: "matches" },
] as const;

export function NavLinks({ mobile = false, isAdmin = false }: { mobile?: boolean; isAdmin?: boolean }) {
  const path = usePathname();
  const { d } = useI18n();
  const labels: Record<(typeof LINKS)[number]["key"] | "insights", string> = {
    discover: d.common.discover,
    saved: d.common.saved,
    matches: d.common.matches,
    insights: d.common.insights,
  };
  const links = isAdmin
    ? [...LINKS.map((l) => ({ ...l, label: labels[l.key] })), { href: "/insights", key: "insights" as const, label: labels.insights }]
    : LINKS.map((l) => ({ ...l, label: labels[l.key] }));

  return (
    <nav
      className={
        mobile
          ? "mx-auto flex max-w-6xl justify-between px-5 py-2 text-sm"
          : "hidden items-center gap-1 text-sm md:flex"
      }
    >
      {links.map((l) => {
        const active = path.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`rounded-full px-4 py-2 font-medium transition ${
              active ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"
            }`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}

// Profile icon in the top-right corner: opens the Personal Account page (A9-01).
export function AccountLink({ fullName, role }: { fullName: string; role: string }) {
  const path = usePathname();
  const { d } = useI18n();
  const active = path.startsWith("/account");
  const initials = fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  return (
    <Link
      href="/account"
      aria-label={d.nav.accountLabel}
      title={d.nav.accountLabel}
      className={`group flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 transition ${
        active ? "border-ink bg-ink text-paper" : "border-ink/20 hover:border-ink"
      }`}
    >
      <span
        className={`grid size-9 place-items-center rounded-full font-mono text-sm font-medium ${
          role === "investor" ? "bg-moss text-paper" : "bg-signal text-white"
        }`}
      >
        {initials || "?"}
      </span>
      <span className="text-sm font-medium">{d.common.account}</span>
    </Link>
  );
}
