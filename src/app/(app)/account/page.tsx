import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { signOut } from "@/app/auth/actions";
import { ImageUploadField } from "@/components/image-upload";
import { requireSession } from "@/lib/session";
import { getDictionary } from "@/lib/i18n/server";
import { DeleteAccountForm } from "./delete-account-form";
import { NameForm } from "./name-form";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.account.metadataTitle };
}

// Personal Account (A9-01..03): personal info, edit profile, activity statistics.
export default async function AccountPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const { supabase, userId, email, fullName, avatarUrl, role, ownCardId, isAdmin } = await requireSession();
  const { d } = await getDictionary();
  if (!ownCardId && !isAdmin) redirect("/onboarding");
  const founder = role === "founder";
  const other = founder ? d.discover.investorsWord : d.discover.startupsWord;

  const [{ data: swipes }, { count: matchCount }] = await Promise.all([
    supabase.from("swipes").select("action").eq("actor_id", userId),
    supabase.from("matches").select("id", { count: "exact", head: true }),
  ]);
  const count = (a: string) => (swipes ?? []).filter((s) => s.action === a).length;

  const stats = [
    { label: d.account.statRight, value: count("interested"), note: d.account.statRightNote.replace("{other}", other), href: "/swipes?direction=interested" },
    { label: d.account.statLeft, value: count("pass"), note: d.account.statLeftNote.replace("{other}", other), href: "/swipes?direction=pass" },
    { label: d.account.statSaved, value: count("save"), note: d.account.statSavedNote, href: "/saved" },
    { label: d.account.statMatches, value: matchCount ?? 0, note: d.account.statMatchesNote, href: "/matches" },
  ];

  return (
    <main className="mx-auto max-w-5xl px-5 pb-24 pt-10">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-ink-soft">{d.account.eyebrow}</p>
      <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,3.8rem)] leading-[0.95] tracking-tight">
        {d.account.hi.replace("{name}", fullName.split(" ")[0])}
      </h1>
      {saved === "1" && (
        <p role="status" className="mt-6 inline-block rounded-xl border border-moss/30 bg-moss/10 px-4 py-3 text-sm text-moss">
          {d.account.savedNotice}
        </p>
      )}

      <section id="statistics" className="mt-10">
        <h2 className="font-display text-2xl">{d.account.activity}</h2>
        <p className="mt-1 text-sm text-ink-soft">{d.account.activityNote}</p>
        <div className="mt-5 grid gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => (
            <Link key={s.label} href={s.href} className="group bg-paper p-6 transition hover:bg-white">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{s.label}</p>
              <p className="mt-4 font-display text-5xl">{s.value}</p>
              <p className="mt-2 flex items-center gap-1 text-sm text-ink-soft transition group-hover:text-signal">
                {s.note}
                <ArrowRight className="size-3.5" aria-hidden />
              </p>
            </Link>
          ))}
        </div>
      </section>

      <div className="mt-10 grid gap-6 lg:grid-cols-2">
        <section className="rounded-3xl border border-line bg-paper p-6 sm:p-8">
          <h2 className="font-display text-2xl">{d.account.personalInfo}</h2>
          <div className="mt-6 space-y-5">
            <ImageUploadField
              kind="avatar"
              shape="circle"
              label={d.account.profilePhoto}
              hint={d.account.profilePhotoHint}
              initialUrl={avatarUrl}
            />
            <NameForm fullName={fullName} />
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.common.email}</dt>
              <dd className="break-all">{email}</dd>
              <dt className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-soft">{d.account.role}</dt>
              <dd>{d.catalog.roles[role]}</dd>
            </dl>
          </div>
        </section>

        <section className="flex flex-col rounded-3xl border border-line bg-paper p-6 sm:p-8">
          <h2 className="font-display text-2xl">{founder ? d.account.startupProfile : d.account.investorProfile}</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {founder
              ? d.account.founderCardDesc
              : d.account.investorCardDesc}
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/onboarding" className="rounded-2xl bg-signal px-5 py-3 font-medium text-white transition hover:bg-ink">
              {d.account.editProfile}
            </Link>
            <Link href="/discover" className="rounded-2xl border-2 border-ink px-5 py-2.5 font-medium transition hover:border-signal hover:text-signal">
              {d.account.continueDiscovering}
            </Link>
          </div>
          <form action={signOut} className="mt-auto pt-8">
            <button className="text-sm font-medium text-ink-soft underline decoration-ink/30 underline-offset-4 transition hover:text-signal">
              {d.common.logOut}
            </button>
          </form>
        </section>
      </div>

      <section className="mt-6 rounded-3xl border border-signal/30 bg-signal/5 p-6 sm:p-8">
        <h2 className="font-display text-2xl">{d.account.deleteTitle}</h2>
        <p className="mt-2 max-w-2xl text-sm text-ink-soft">
          {d.account.deleteDesc}
        </p>
        <DeleteAccountForm />
      </section>
    </main>
  );
}
