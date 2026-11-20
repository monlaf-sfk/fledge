import type { Metadata } from "next";
import { AuthShell } from "@/components/auth-shell";
import { PageView } from "@/components/public-track";
import { getDictionary } from "@/lib/i18n/server";
import { SignupForm } from "./signup-form";

export async function generateMetadata(): Promise<Metadata> {
  const { d } = await getDictionary();
  return { title: d.auth.signup.metadataTitle };
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const { role } = await searchParams;
  const initialRole = role === "founder" || role === "investor" ? role : undefined;
  const { d } = await getDictionary();

  return (
    <AuthShell
      eyebrow={d.auth.signup.eyebrow}
      title={
        <>
          {d.auth.signup.titleA} <em className="italic text-signal">{d.auth.signup.titleB}</em>
        </>
      }
      flow={d.auth.flow}
      aside={
        <blockquote className="max-w-sm">
          <p className="font-display text-4xl leading-tight">{d.auth.signup.quote}</p>
          <footer className="mt-6 font-mono text-xs uppercase tracking-[0.2em] text-paper/50">
            {d.auth.signup.quoteFooter}
          </footer>
        </blockquote>
      }
    >
      <PageView name="signup_viewed" props={{ role: initialRole ?? "none" }} />
      <SignupForm initialRole={initialRole} />
    </AuthShell>
  );
}
