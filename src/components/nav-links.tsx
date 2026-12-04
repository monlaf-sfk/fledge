"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Trophy, type LucideIcon } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";

type NavKey = "discover" | "likes" | "saved" | "matches" | "battle" | "insights";
type NavItem = { href: string; key: NavKey; Icon?: LucideIcon };

const LINKS: NavItem[] = [
  { href: "/discover", key: "discover" },
  { href: "/likes", key: "likes" },
  { href: "/saved", key: "saved" },
  { href: "/matches", key: "matches" },
  { href: "/battle", key: "battle", Icon: Trophy },
];

export function NavLinks({ mobile = false, isAdmin = false }: { mobile?: boolean; isAdmin?: boolean }) {
  const path = usePathname();
  const { d } = useI18n();
  const labels: Record<NavKey, string> = {
    discover: d.common.discover,
    likes: d.common.likes,
    saved: d.common.saved,
    matches: d.common.matches,
    battle: d.common.battle,
    insights: d.common.insights,
  };
  const links: NavItem[] = isAdmin
    ? [...LINKS, { href: "/insights", key: "insights" }]
    : LINKS;

  return (
    <nav
      className={
        mobile
          ? "mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-1 px-3 py-2 text-xs sm:text-sm"
          : "hidden items-center gap-1 text-sm md:flex"
      }
    >
      {links.map((l) => {
        const active = path.startsWith(l.href);
        const Icon = l.Icon;
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 font-medium transition sm:px-4 ${
              active ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"
            }`}
          >
            {Icon && <Icon className="size-3.5" strokeWidth={2.2} aria-hidden />}
            {labels[l.key]}
          </Link>
        );
      })}
    </nav>
  );
}

// Profile icon in the top-right corner: opens the Personal Account page (A9-01).
export function AccountLink({ fullName, role, avatarUrl }: { fullName: string; role: string; avatarUrl?: string }) {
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
        className={`grid size-9 place-items-center overflow-hidden rounded-full font-mono text-sm font-medium ${
          role === "investor" ? "bg-moss text-paper" : "bg-signal text-white"
        }`}
      >
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt="" className="size-full object-cover" />
        ) : (
          initials || "?"
        )}
      </span>
      <span className="text-sm font-medium">{d.common.account}</span>
    </Link>
  );
}
