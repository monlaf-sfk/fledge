"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { LOCALE_LABEL, LOCALE_NAME, LOCALES, type Locale } from "@/lib/i18n/config";
import { setLocale } from "@/lib/i18n/actions";
import { useI18n } from "@/lib/i18n/client";

// Cookie-based locale switch: URL stays the same, server components re-render.
export function LanguageSwitcher({
  inverted = false,
  className = "",
}: {
  inverted?: boolean;
  className?: string;
}) {
  const { locale, d } = useI18n();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const change = (next: Locale) => {
    if (next === locale) return;
    startTransition(async () => {
      await setLocale(next);
      router.refresh();
    });
  };

  return (
    <div
      role="group"
      aria-label={d.common.language}
      className={`inline-flex items-center rounded-full border p-0.5 text-[11px] font-mono uppercase tracking-wider ${
        inverted ? "border-paper/25 text-paper/70" : "border-ink/20 text-ink-soft"
      } ${pending ? "opacity-60" : ""} ${className}`}
    >
      {LOCALES.map((l) => {
        const active = l === locale;
        return (
          <button
            key={l}
            type="button"
            onClick={() => change(l)}
            aria-pressed={active}
            title={LOCALE_NAME[l]}
            className={`rounded-full px-2 py-1 transition ${
              active
                ? inverted
                  ? "bg-paper text-ink"
                  : "bg-ink text-paper"
                : inverted
                  ? "hover:text-paper"
                  : "hover:text-ink"
            }`}
          >
            {LOCALE_LABEL[l]}
          </button>
        );
      })}
    </div>
  );
}
