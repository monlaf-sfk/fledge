"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { signIn, type AuthState } from "@/app/auth/actions";
import { resetAnalytics } from "@/components/analytics-provider";
import { Field, FormAlert } from "@/components/auth-shell";
import { useI18n } from "@/lib/i18n/client";

export function LoginForm({ next, linkError, signedOut }: { next?: string; linkError?: boolean; signedOut?: boolean }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signIn, {});
  const { d } = useI18n();

  useEffect(() => {
    if (signedOut) resetAnalytics();
  }, [signedOut]);

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label={d.common.email} name="email" type="email" autoComplete="email" required defaultValue={state.fields?.email} placeholder="you@startup.kz" />
      <Field label={d.common.password} name="password" type="password" autoComplete="current-password" required />

      <FormAlert
        error={state.error ?? (linkError ? d.auth.login.invalidLink : undefined)}
        message={signedOut ? d.auth.login.signedOut : undefined}
      />

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-2xl bg-ink px-6 py-4 text-lg font-medium text-paper transition hover:bg-signal disabled:opacity-60"
      >
        {pending ? d.auth.login.submitting : d.auth.login.submit}
      </button>

      <p className="text-center text-sm text-ink-soft">
        {d.auth.login.newHere}{" "}
        <Link href="/signup" className="font-medium text-ink underline decoration-signal decoration-2 underline-offset-4">
          {d.auth.login.createAccount}
        </Link>
      </p>
    </form>
  );
}
