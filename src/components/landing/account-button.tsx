"use client";

import { useI18n } from "@/lib/i18n/client";
import Link from "next/link";
import { UserRound } from "lucide-react";

// Account shortcut shown on the landing page once a visitor is signed in.
export function AccountButton({ className = "" }: { className?: string }) {
  const { d } = useI18n();
  return (
    <Link href="/discover" aria-label={d.common.goDiscover} title={d.common.discover} className={className}>
      <UserRound className="size-5" aria-hidden />
    </Link>
  );
}
