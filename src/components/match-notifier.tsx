"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Heart, X } from "lucide-react";
import { pollNewMatches, type NewMatch } from "@/app/(app)/matches/notify-actions";
import { useI18n } from "@/lib/i18n/client";

const SINCE_KEY = "fledge_match_since";
const SEEN_KEY = "fledge_match_seen";
const POLL_MS = 15_000;
// A match this fresh was probably created by this user's own swipe; the swipe UI
// shows its own pop-up and marks it seen, so give it a moment before notifying.
const GRACE_MS = 4_000;

function readSeen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

// Called by the swipe UI when it already showed the match pop-up.
export function markMatchSeen(id: string) {
  try {
    const seen = readSeen().filter((s) => s !== id);
    localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, id].slice(-50)));
  } catch {}
}

export function MatchNotifier() {
  const { d } = useI18n();
  const pathname = usePathname();
  const [match, setMatch] = useState<NewMatch | null>(null);
  const busy = useRef(false);

  const poll = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      let since: string | null = null;
      try {
        since = localStorage.getItem(SINCE_KEY);
      } catch {}
      const res = await pollNewMatches(since);
      if (!since) {
        localStorage.setItem(SINCE_KEY, res.now);
        return;
      }

      const cutoff = new Date(res.now).getTime() - GRACE_MS;
      const seen = new Set(readSeen());
      let latest: NewMatch | null = null;
      for (const m of res.matches) {
        if (new Date(m.createdAt).getTime() > cutoff) break;
        localStorage.setItem(SINCE_KEY, m.createdAt);
        if (seen.has(m.id)) continue;
        markMatchSeen(m.id);
        latest = m;
      }
      if (latest) setMatch(latest);
    } catch {
      // Polling is best effort; the Matches page still lists everything.
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    void poll();
  }, [poll, pathname]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void poll();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [poll]);

  useEffect(() => {
    if (!match) return;
    const t = setTimeout(() => setMatch(null), 10_000);
    return () => clearTimeout(t);
  }, [match]);

  if (!match) return null;

  return (
    <div
      role="status"
      className="rise fixed inset-x-0 top-20 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-4 rounded-2xl bg-ink px-5 py-3 text-sm text-paper shadow-xl"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-signal text-white">
        <Heart className="size-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-paper/60">{d.discover.itsMatch}</p>
        <p className="truncate">{d.discover.matchedWith.replace("{name}", match.name)}</p>
      </div>
      <Link
        href={`/matches/${match.id}`}
        onClick={() => setMatch(null)}
        className="inline-flex shrink-0 items-center gap-1 font-medium text-signal underline-offset-4 hover:underline"
      >
        {d.discover.openChat}
        <ArrowRight className="size-4" aria-hidden />
      </Link>
      <button onClick={() => setMatch(null)} aria-label="Close" className="shrink-0 text-paper/60 hover:text-paper">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
