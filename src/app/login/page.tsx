import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { PageView } from "@/components/public-track";
import { getDictionary } from "@/lib/i18n/server";
import { LoginForm } from "./login-form";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.auth.login.metadataTitle };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; signed_out?: string }>;
}) {
  const { next, error, signed_out } = await searchParams;
  const { d } = await getDictionary();

  return (
    <AuthShell
      eyebrow={d.auth.login.eyebrow}
      title={
        <>
          {d.auth.login.titleA} <em className="italic text-signal">{d.auth.login.titleB}</em>
        </>
      }
      flow={d.auth.flow}
      aside={
        <div className="max-w-sm space-y-4">
          {[d.auth.login.actionPass, d.auth.login.actionSave, d.auth.login.actionInterested].map((a, i) => (
            <div
              key={a}
              className={`flex items-center justify-between rounded-2xl px-6 py-5 font-display text-3xl ${
                i === 2 ? "bg-signal text-white" : "border border-paper/20"
              }`}
            >
              {a}
              <span className="font-mono text-xs uppercase tracking-[0.2em] opacity-60">0{i + 1}</span>
            </div>
          ))}
        </div>
      }
    >
      <PageView name="login_viewed" />
      <LoginForm next={next} linkError={error === "link"} signedOut={signed_out === "1"} />
    </AuthShell>
  );
}
