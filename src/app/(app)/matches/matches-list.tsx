"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { DemoBadge } from "@/components/cards";
import type { MatchListItem } from "@/lib/matches";
import { useI18n } from "@/lib/i18n/client";

type Filter = "all" | "founder" | "investor";

export function MatchesList({ items }: { items: MatchListItem[] }) {
  const { d } = useI18n();
  const [filter, setFilter] = useState<Filter>("all");

  if (items.length === 0) {
    return (
      <div className="mt-10 rounded-[26px] border-2 border-dashed border-ink/20 p-10 text-center">
        <p className="text-ink-soft">{d.matches.empty}</p>
        <Link href="/discover" className="mt-6 inline-block rounded-full bg-ink px-5 py-3 font-medium text-paper hover:bg-signal">
          {d.common.goToDiscover}
        </Link>
      </div>
    );
  }

  const filtered = filter === "all" ? items : items.filter((item) => item.otherRole === filter);
  const options: { key: Filter; label: string }[] = [
    { key: "all", label: d.matches.filterAll },
    { key: "founder", label: d.matches.filterFounders },
    { key: "investor", label: d.matches.filterInvestors },
  ];

  return (
    <>
      <div className="mt-8 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.matches.filterLabel}</p>
        <div
          role="tablist"
          aria-label={d.matches.filterAria}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const index = options.findIndex((o) => o.key === filter);
            const next = (index + (e.key === "ArrowRight" ? 1 : options.length - 1)) % options.length;
            setFilter(options[next].key);
          }}
          className="inline-flex w-fit rounded-full border border-ink/15 bg-white/70 p-1"
        >
          {options.map((option) => {
            const active = filter === option.key;
            return (
              <button
                key={option.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(option.key)}
                className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                  active ? "bg-ink text-paper" : "text-ink-soft hover:text-ink"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="mt-6 rounded-[26px] border-2 border-dashed border-ink/20 p-10 text-center">
          <p className="text-ink-soft">{d.matches.emptyFiltered}</p>
        </div>
      ) : (
        <ul className="mt-6 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-white/60">
          {filtered.map((item) => (
            <li key={item.id}>
              <Link href={`/matches/${item.id}`} className="flex items-center justify-between gap-4 px-6 py-5 transition hover:bg-white">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-display text-2xl">
                    <span className="truncate">{item.title}</span>
                    {item.isDemo && <DemoBadge />}
                  </p>
                  <p className="mt-1 truncate text-sm text-ink-soft">{item.subtitle}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper">
                  {d.matches.chat} <ArrowRight className="size-3.5" aria-hidden />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
